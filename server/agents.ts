import fs from 'fs'
import path from 'path'
import { createRequire } from 'module'
import { packageJson } from './packageRoot.ts'
import type { AgentProvider } from './settings.ts'

const CLAUDE_ACP_PACKAGE = '@agentclientprotocol/claude-agent-acp'

// The Claude Code ACP bridge bundles the whole Claude Code binary (~250 MB),
// so the published package does not depend on it: npx fetches it the first
// time someone chats with Claude, into npm's cache. A clone of the repository
// has it as a dev dependency and runs that copy, offline. Either way it is run
// from Frameground's side: the agent is spawned in the project folder, where
// a bare `npx claude-agent-acp` would not find it.
function claudeAcpCommand(): { cmd: string; args: string[]; onDemand: boolean } {
  try {
    const require = createRequire(import.meta.url)
    const pkg = require.resolve(`${CLAUDE_ACP_PACKAGE}/package.json`)
    return { cmd: process.execPath, args: [path.join(path.dirname(pkg), 'dist', 'index.js')], onDemand: false }
  } catch {
    const range = packageJson().devDependencies?.[CLAUDE_ACP_PACKAGE]
    const spec = range ? `${CLAUDE_ACP_PACKAGE}@${range}` : CLAUDE_ACP_PACKAGE
    // --loglevel=error keeps npm's notices off stdout, which carries the protocol.
    const npxArgs = ['--yes', '--loglevel=error', spec]
    const npxCli = findNpxCli()
    return npxCli
      ? { cmd: process.execPath, args: [npxCli, ...npxArgs], onDemand: true }
      : { cmd: 'npx', args: npxArgs, onDemand: true }
  }
}

// npm's npx script, run with this Node rather than through the `npx` command:
// on Windows that command is npx.cmd, which Node only starts through a shell,
// and cmd.exe would eat the ^ in a version range like ^0.31.1.
function findNpxCli(): string | null {
  const candidates: string[] = []
  // Set by npm when Frameground was started by npx or an npm script.
  const npmExec = process.env.npm_execpath
  if (npmExec) candidates.push(path.join(path.dirname(npmExec), 'npx-cli.js'))
  const nodeDir = path.dirname(process.execPath)
  candidates.push(
    path.join(nodeDir, 'node_modules', 'npm', 'bin', 'npx-cli.js'), // Windows installs
    path.join(nodeDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npx-cli.js'), // Unix installs
  )
  return candidates.find(p => fs.existsSync(p)) ?? null
}

const CLAUDE_ACP = claudeAcpCommand()

export interface AgentAdapter {
  cmd: string
  baseArgs: string[]
  label: string
  installHint?: string
  // Set when the first start downloads the agent, so it can take minutes.
  downloadsOnFirstUse?: boolean
  // Build the args used to spawn the adapter for a given model. Some adapters
  // accept a CLI flag (gemini), others want the model via environment
  // (claude-agent-acp via ANTHROPIC_MODEL), and some don't expose either at
  // spawn time (opencode acp, codex-acp) — those return the bare baseArgs.
  buildArgs(model: string): string[]
  // Environment overrides layered on top of process.env at spawn time.
  buildEnv(model: string): Record<string, string>
  // Hardcoded fallback list shown when newSession doesn't return availableModels.
  fallbackModels: { modelId: string; name: string }[]
}

export const AGENT_ADAPTERS: Record<AgentProvider, AgentAdapter> = {
  'claude-code': {
    cmd: CLAUDE_ACP.cmd,
    baseArgs: CLAUDE_ACP.args,
    label: 'Claude Code',
    downloadsOnFirstUse: CLAUDE_ACP.onDemand,
    buildArgs() {
      return [...CLAUDE_ACP.args]
    },
    buildEnv(model) {
      const env: Record<string, string> = {}
      if (model) env.ANTHROPIC_MODEL = model
      return env
    },
    fallbackModels: [
      { modelId: 'claude-sonnet-4-6', name: 'Sonnet 4.6' },
      { modelId: 'claude-opus-4-7', name: 'Opus 4.7' },
      { modelId: 'claude-haiku-4-5', name: 'Haiku 4.5' },
    ],
  },
  gemini: {
    cmd: 'gemini',
    baseArgs: ['--experimental-acp'],
    label: 'Gemini CLI',
    installHint: 'npm i -g @google/gemini-cli',
    buildArgs(model) {
      const args = ['--experimental-acp']
      if (model) args.push('--model', model)
      return args
    },
    buildEnv() {
      return {}
    },
    fallbackModels: [
      { modelId: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro' },
      { modelId: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash' },
    ],
  },
  opencode: {
    cmd: 'opencode',
    baseArgs: ['acp'],
    label: 'OpenCode',
    installHint: 'https://opencode.ai/docs/install',
    buildArgs() {
      return ['acp']
    },
    buildEnv() {
      return {}
    },
    fallbackModels: [
      { modelId: 'default', name: 'Default (opencode config)' },
    ],
  },
  codex: {
    cmd: 'codex-acp',
    baseArgs: [],
    label: 'Codex (codex-acp bridge)',
    installHint: "cargo install codex-acp — OpenAI's codex CLI does not yet speak ACP natively",
    buildArgs() {
      return []
    },
    // Best-effort: codex respects OPENAI_MODEL in many setups; the codex-acp
    // bridge is unverified.
    buildEnv(model) {
      const env: Record<string, string> = {}
      if (model) env.OPENAI_MODEL = model
      return env
    },
    fallbackModels: [
      { modelId: 'gpt-5', name: 'GPT-5' },
      { modelId: 'o3', name: 'o3' },
    ],
  },
}

export function getAdapter(provider: AgentProvider): AgentAdapter {
  return AGENT_ADAPTERS[provider]
}
