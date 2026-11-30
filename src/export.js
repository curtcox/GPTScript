/* Browser download helpers for .gpt source, execution trace, workspace JSON, and SVG/PNG tool graphs. */
(() => {
  function download(data, filename, mime = 'text/plain;charset=utf-8') {
    const blob = data instanceof Blob ? data : new Blob([data], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function svgToPng(svgText, scale = 2) {
    return new Promise((resolve, reject) => {
      const svgBlob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(svgBlob);
      const img = new Image();
      img.onload = () => {
        try {
          const w = Math.max(1, Math.round((img.naturalWidth || 640) * scale));
          const h = Math.max(1, Math.round((img.naturalHeight || 360) * scale));
          const canvas = document.createElement('canvas');
          canvas.width = w;
          canvas.height = h;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          URL.revokeObjectURL(url);
          canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('PNG export failed.'))), 'image/png');
        } catch (err) {
          URL.revokeObjectURL(url);
          reject(err);
        }
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error('Could not rasterize SVG graph.'));
      };
      img.src = url;
    });
  }

  const GPTScriptExport = { download, svgToPng };
  if (typeof module !== 'undefined' && module.exports) module.exports = GPTScriptExport;
  else globalThis.GPTScriptExport = GPTScriptExport;
})();
