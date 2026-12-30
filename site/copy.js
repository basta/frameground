for (const b of document.querySelectorAll('[data-copy]')) {
  const label = b.querySelector('span');
  b.addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(b.dataset.copy);
      label.textContent = 'Copied';
    } catch {
      label.textContent = 'Select it';
    }
    setTimeout(() => { label.textContent = 'Copy'; }, 1800);
  });
}
