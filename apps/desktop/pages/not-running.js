const button = document.getElementById('start');
button.addEventListener('click', () => {
  window.alterEgoDesktop.startEngine();
  button.disabled = true;
  document.getElementById('state').textContent = 'Starting…';
  setTimeout(() => {
    button.disabled = false;
    document.getElementById('state').textContent =
      'It did not start. Its messages are in: journalctl --user -u alter-ego';
  }, 20000);
});
