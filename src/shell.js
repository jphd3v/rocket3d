// The outer page, which stays while the game inside it loads anew for every
// level. Browsers allow sound once the player has pressed a key or clicked, and
// Firefox forgets that when a page is left, so a game that reloaded itself would
// begin every level in silence.
const frame = document.getElementById('game');

function focusGame() {
  frame.contentWindow.focus();
}

frame.addEventListener('load', function () {
  // The address names the level that is being played, for a reload or a link.
  const { search } = frame.contentWindow.location;
  history.replaceState(null, '', window.location.pathname + search);
  focusGame();
});
window.addEventListener('focus', focusGame);
frame.src = 'game.html' + window.location.search;
