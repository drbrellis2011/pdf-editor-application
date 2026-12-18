// ================= toolbar look (View menu) =================
// Wrap loose button text in <span class="tx"> so icons and words can be shown or hidden separately.
document.querySelectorAll('header button, .bar button').forEach(b => {
  [...b.childNodes].forEach(n => {
    if (n.nodeType === 3 && n.textContent.trim()) { const s = document.createElement('span'); s.className = 'tx'; s.textContent = n.textContent.trim(); n.replaceWith(s); }
  });
  if (!b.getAttribute('aria-label') && b.querySelector('.tx') && b.querySelector('svg.i:not(.s)')) b.setAttribute('aria-label', b.querySelector('.tx').textContent);
});
const TB_STYLES = ['large', 'small', 'icon', 'text'];
function setToolbarStyle(s){
  if (!TB_STYLES.includes(s)) s = 'small';
  document.documentElement.dataset.tb = s;
  document.querySelectorAll('[data-tb]').forEach(b => { if (b !== document.documentElement) b.setAttribute('aria-checked', b.dataset.tb === s); });
  try { localStorage.setItem('moosepdf.toolbar', s); } catch (e) {}
}
let tbSaved = null; try { tbSaved = localStorage.getItem('moosepdf.toolbar'); } catch (e) {}
setToolbarStyle(tbSaved || 'small');
$('mView').addEventListener('click', e => { const b = e.target.closest('[data-tb]'); if (!b) return; setToolbarStyle(b.dataset.tb); closeMenus(); dispatchEvent(new Event('resize')); });
