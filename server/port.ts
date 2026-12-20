// The port Frameground listens on, in development and from the CLI alike.
// The agent skills call the API at http://localhost:4747, so keep the two in
// step. Not Vite's 5173: users often run their own app there next to us.
export const DEFAULT_PORT = 4747
