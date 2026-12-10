const imageFormats = new Set(['image/png', 'image/jpeg', 'image/webp']);
export const acceptFiles = '.pdf,.txt,.md,.png,.jpg,.jpeg,.webp';

let pdfModule;

async function extractPdf(file) {
  pdfModule ??= Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]).then(([pdf, worker]) => {
    pdf.GlobalWorkerOptions.workerSrc = worker.default;
    return pdf;
  });
  const pdf = await pdfModule;
  const task = pdf.getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    cMapUrl: '/pdf/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/pdf/standard_fonts/',
    wasmUrl: '/pdf/wasm/',
    isEvalSupported: false,
  });
  try {
    const doc = await task.promise;
    const pages = [];
    let remaining = 240_000;
    const limit = Math.min(doc.numPages, 150);
    let read = 0;
    for (let page = 1; page <= limit && remaining > 0; page++) {
      const current = await doc.getPage(page);
      const content = await current.getTextContent();
      const wholeText = content.items.map(item => item.str ? item.str + (item.hasEOL ? '\n' : ' ') : '').join('').trim();
      const text = wholeText.slice(0, remaining);
      if (text) pages.push({ page, text });
      remaining -= wholeText.length;
      read = page;
    }
    if (!pages.length) throw new Error('Nessun testo selezionabile. Per una scansione, allega la pagina come immagine.');
    const truncated = read < doc.numPages || remaining < 0;
    return { pages, detail: truncated ? `Estratto parziale · ${read}/${doc.numPages} pagine` : `${doc.numPages} pag.` };
  } finally {
    await task.destroy();
  }
}

export async function readAttachment(file) {
  if (file.size === 0) throw new Error('Il file è vuoto.');
  if (file.size > 30 * 1024 * 1024) throw new Error('Dimensione massima per file: 30 MB.');
  const metadata = { id: crypto.randomUUID(), name: file.name, size: file.size };
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    return { ...metadata, kind: 'pdf', blob: file, ...await extractPdf(file) };
  }
  if (imageFormats.has(file.type) || /\.(png|jpe?g|webp)$/i.test(file.name)) {
    const image = await createImageBitmap(file);
    try {
      const scale = Math.min(1, 1200 / Math.max(image.width, image.height));
      const canvas = new OffscreenCanvas(Math.max(1, Math.round(image.width * scale)), Math.max(1, Math.round(image.height * scale)));
      canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
      return { ...metadata, kind: 'image', blob: await canvas.convertToBlob({ type: 'image/png' }), detail: 'Immagine' };
    } finally {
      image.close();
    }
  }
  if (/\.(txt|md)$/i.test(file.name)) {
    const text = (await file.slice(0, 240_000).text()).trim();
    if (!text) throw new Error('Nessun testo da leggere.');
    return { ...metadata, kind: 'text', blob: file, pages: [{ text }], detail: file.size > 240_000 ? 'Estratto parziale' : 'Testo' };
  }
  throw new Error('Formati supportati: PDF, TXT, MD, PNG, JPEG e WebP.');
}
