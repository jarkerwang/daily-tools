const vendor = new URL('./vendor/', import.meta.url);
let library;
let worker;
let progress;
let busy = false;

function loadLibrary() {
  if (!library) {
    library = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = new URL('tesseract.min.js', vendor).href;
      script.onload = () => resolve(window.Tesseract);
      script.onerror = () => {
        script.remove();
        library = null;
        reject(new Error('无法加载本机的截图识别组件。'));
      };
      document.head.append(script);
    });
  }
  return library;
}

export async function readImage(file, update) {
  if (busy) throw new Error('正在识别另一张图片，请稍等。');
  busy = true;
  progress = update;
  try {
    if (!worker) {
      update('正在加载本地识别模型…');
      const tesseract = await loadLibrary();
      worker = await tesseract.createWorker(['chi_sim', 'eng'], 1, {
        workerPath: new URL('worker.min.js', vendor).href,
        corePath: new URL('tesseract-core-lstm.wasm.js', vendor).href,
        langPath: new URL('lang', vendor).href,
        workerBlobURL: false,
        cacheMethod: 'none',
        logger: report => {
          if (report.status === 'recognizing text') {
            progress?.(`正在识别文字 ${Math.round(report.progress * 100)}%…`);
          }
        },
      });
    }
    const result = await worker.recognize(file);
    const value = result.data.text.trim();
    if (!value) throw new Error('未识别出文字，可直接手动输入。');
    return value;
  } finally {
    progress = null;
    busy = false;
  }
}
