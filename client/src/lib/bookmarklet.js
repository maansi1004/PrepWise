// Generates a draggable 1-click browser bookmarklet that opens PrepAll's /capture page
// pre-filled with the active tab's URL, document title, and any highlighted text snippet.

export function buildClipperBookmarklet(appOrigin = window.location.origin) {
  const base = String(appOrigin || '').replace(/\/+$/, '');
  return `javascript:void((function(){var s=window.getSelection?String(window.getSelection()).trim().slice(0,1200):'';window.open(${JSON.stringify(
    base,
  )}+'/capture?url='+encodeURIComponent(location.href)+'&title='+encodeURIComponent(document.title||'')+(s?'&note='+encodeURIComponent(s):''),'_blank','noopener');})())`;
}
