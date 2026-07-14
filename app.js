(() => {
  const MB = 1024 * 1024;
  const LIMIT_MB = 20;
  const WARN_MB = 18;
  const MAX_FRAMES = 240;
  const DITHER_ESTIMATE_FACTOR = 0.55;
  const DITHER_SAMPLE_LIMIT = 12000;
  const QUALITY = {
    high: { label: "높음", colors: 256, estimateFactor: 0.22, sampleLimit: 36000 },
    normal: { label: "보통", colors: 128, estimateFactor: 0.16, sampleLimit: 26000 },
    small: { label: "용량 우선", colors: 64, estimateFactor: 0.1, sampleLimit: 18000 },
  };

  const el = {
    fileInput: document.getElementById("fileInput"),
    fileName: document.getElementById("fileName"),
    video: document.getElementById("video"),
    startInput: document.getElementById("startInput"),
    endInput: document.getElementById("endInput"),
    setStartButton: document.getElementById("setStartButton"),
    setEndButton: document.getElementById("setEndButton"),
    widthSelect: document.getElementById("widthSelect"),
    fpsInput: document.getElementById("fpsInput"),
    qualitySelect: document.getElementById("qualitySelect"),
    ditherButton: document.getElementById("ditherButton"),
    estimateBox: document.querySelector(".estimate"),
    estimateText: document.getElementById("estimateText"),
    statusText: document.getElementById("statusText"),
    percentText: document.getElementById("percentText"),
    progressBar: document.getElementById("progressBar"),
    makeButton: document.getElementById("makeButton"),
    downloadLink: document.getElementById("downloadLink"),
    previewWrap: document.getElementById("previewWrap"),
    gifPreview: document.getElementById("gifPreview"),
    canvas: document.getElementById("workCanvas"),
  };

  let videoUrl = "";
  let gifUrl = "";
  let previousQuality = el.qualitySelect.value;

  function isDitherEnabled() {
    return el.ditherButton.getAttribute("aria-pressed") === "true";
  }

  function setDitherEnabled(enabled) {
    if (enabled) {
      previousQuality = el.qualitySelect.value;
      el.qualitySelect.value = "high";
    } else {
      el.qualitySelect.value = previousQuality;
    }
    el.ditherButton.setAttribute("aria-pressed", String(enabled));
    el.qualitySelect.disabled = enabled;
    updateEstimate();
  }

  function setStatus(text, percent = null) {
    el.statusText.textContent = text;
    if (percent !== null) {
      const value = Math.max(0, Math.min(100, percent));
      el.progressBar.value = value;
      el.percentText.textContent = `${Math.round(value)}%`;
    }
  }

  function setBusy(busy) {
    el.makeButton.disabled = busy || !el.video.src;
    el.fileInput.disabled = busy;
    el.setStartButton.disabled = busy;
    el.setEndButton.disabled = busy;
    el.widthSelect.disabled = busy;
    el.fpsInput.disabled = busy;
    el.qualitySelect.disabled = busy || isDitherEnabled();
    el.ditherButton.disabled = busy;
  }

  function resetOutput() {
    if (gifUrl) {
      URL.revokeObjectURL(gifUrl);
      gifUrl = "";
    }
    el.downloadLink.hidden = true;
    el.downloadLink.removeAttribute("href");
    el.previewWrap.hidden = true;
    el.gifPreview.removeAttribute("src");
    setStatus("대기 중", 0);
  }

  function getJob() {
    const start = Number.parseFloat(el.startInput.value);
    const end = Number.parseFloat(el.endInput.value);
    const fps = Math.max(1, Math.min(30, Number.parseInt(el.fpsInput.value, 10) || 1));
    const dither = isDitherEnabled();
    const quality = dither ? QUALITY.high : QUALITY[el.qualitySelect.value] || QUALITY.normal;

    if (!Number.isFinite(start) || !Number.isFinite(end)) {
      throw new Error("시간 값을 확인하세요.");
    }
    if (end <= start) {
      throw new Error("끝 시간은 시작 시간보다 커야 합니다.");
    }
    if (el.video.duration && end > el.video.duration + 0.05) {
      throw new Error("끝 시간이 동영상 길이보다 깁니다.");
    }

    const dimensions = getOutputDimensions();
    const duration = end - start;
    const frameCount = Math.max(1, Math.ceil(duration * fps));
    return { start, end, duration, fps, quality, dither, frameCount, ...dimensions };
  }

  function getOutputDimensions() {
    const sourceWidth = el.video.videoWidth || 0;
    const sourceHeight = el.video.videoHeight || 0;
    if (!sourceWidth || !sourceHeight) {
      return { width: 0, height: 0 };
    }

    if (el.widthSelect.value === "source") {
      return { width: sourceWidth, height: sourceHeight };
    }

    const width = Number.parseInt(el.widthSelect.value, 10);
    const height = Math.max(1, Math.round(sourceHeight * width / sourceWidth));
    return { width, height };
  }

  function estimateSize(job) {
    if (!job.width || !job.height || job.duration <= 0) {
      return null;
    }
    const factor = job.dither ? DITHER_ESTIMATE_FACTOR : job.quality.estimateFactor;
    return job.duration * job.fps * job.width * job.height * factor / MB;
  }

  function updateEstimate() {
    if (!el.video.src || !el.video.videoWidth) {
      el.estimateText.textContent = "동영상 선택 후 계산";
      el.estimateBox.classList.remove("warn");
      return;
    }

    try {
      const job = getJob();
      const estimate = estimateSize(job);
      if (estimate === null) {
        el.estimateText.textContent = "계산 대기";
        el.estimateBox.classList.remove("warn");
        return;
      }

      if (estimate >= LIMIT_MB) {
        el.estimateText.textContent = `약 ${estimate.toFixed(1)}MB / 20MB 초과 가능`;
        el.estimateBox.classList.add("warn");
      } else if (estimate >= WARN_MB) {
        el.estimateText.textContent = `약 ${estimate.toFixed(1)}MB / 20MB 근접`;
        el.estimateBox.classList.add("warn");
      } else {
        el.estimateText.textContent = `약 ${estimate.toFixed(1)}MB`;
        el.estimateBox.classList.remove("warn");
      }
    } catch (_error) {
      el.estimateText.textContent = "입력값 확인";
      el.estimateBox.classList.add("warn");
    }
  }

  function once(target, eventName) {
    return new Promise(resolve => target.addEventListener(eventName, resolve, { once: true }));
  }

  function seekVideo(time) {
    return new Promise(resolve => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        el.video.removeEventListener("seeked", finish);
        window.setTimeout(resolve, 20);
      };
      el.video.addEventListener("seeked", finish);
      el.video.currentTime = Math.max(0, Math.min(time, el.video.duration || time));
      window.setTimeout(finish, 500);
    });
  }

  async function captureFrames(job) {
    const canvas = el.canvas;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    canvas.width = job.width;
    canvas.height = job.height;

    const frames = [];
    await el.video.play().catch(() => {});
    el.video.pause();

    for (let i = 0; i < job.frameCount; i += 1) {
      const time = Math.min(job.end, job.start + i / job.fps);
      await seekVideo(time);
      ctx.drawImage(el.video, 0, 0, job.width, job.height);
      const imageData = ctx.getImageData(0, 0, job.width, job.height);
      frames.push(imageData.data.slice());
      setStatus("프레임 추출 중", 45 * (i + 1) / job.frameCount);
      await waitFrame();
    }

    return frames;
  }

  function waitFrame() {
    return new Promise(resolve => requestAnimationFrame(resolve));
  }

  function collectSamples(frames, sampleLimit) {
    const pixelsPerFrame = frames[0].length / 4;
    const totalPixels = pixelsPerFrame * frames.length;
    const step = Math.max(1, Math.ceil(totalPixels / sampleLimit));
    const samples = [];
    let visited = 0;

    for (const frame of frames) {
      for (let i = 0; i < frame.length; i += 4) {
        if (visited % step === 0) {
          samples.push((frame[i] << 16) | (frame[i + 1] << 8) | frame[i + 2]);
        }
        visited += 1;
      }
    }
    return samples;
  }

  function collectFrameSamples(frame, sampleLimit) {
    const pixelCount = frame.length / 4;
    const step = Math.max(1, Math.ceil(pixelCount / sampleLimit));
    const samples = [];
    for (let pixel = 0; pixel < pixelCount; pixel += step) {
      const i = pixel * 4;
      samples.push((frame[i] << 16) | (frame[i + 1] << 8) | frame[i + 2]);
    }
    return samples;
  }

  function channelValue(color, channel) {
    if (channel === 0) return (color >> 16) & 255;
    if (channel === 1) return (color >> 8) & 255;
    return color & 255;
  }

  function createBox(colors) {
    let rMin = 255;
    let rMax = 0;
    let gMin = 255;
    let gMax = 0;
    let bMin = 255;
    let bMax = 0;

    for (const color of colors) {
      const r = (color >> 16) & 255;
      const g = (color >> 8) & 255;
      const b = color & 255;
      if (r < rMin) rMin = r;
      if (r > rMax) rMax = r;
      if (g < gMin) gMin = g;
      if (g > gMax) gMax = g;
      if (b < bMin) bMin = b;
      if (b > bMax) bMax = b;
    }

    const rRange = rMax - rMin;
    const gRange = gMax - gMin;
    const bRange = bMax - bMin;
    const channel = rRange >= gRange && rRange >= bRange ? 0 : gRange >= bRange ? 1 : 2;
    return {
      colors,
      channel,
      score: Math.max(1, rRange) * Math.max(1, gRange) * Math.max(1, bRange) * colors.length,
    };
  }

  function medianCut(samples, maxColors) {
    if (!samples.length) {
      return [[0, 0, 0], [255, 255, 255]];
    }

    let boxes = [createBox(samples)];
    while (boxes.length < maxColors) {
      boxes.sort((a, b) => b.score - a.score);
      const box = boxes.shift();
      if (!box || box.colors.length <= 1) {
        if (box) boxes.push(box);
        break;
      }

      box.colors.sort((a, b) => channelValue(a, box.channel) - channelValue(b, box.channel));
      const middle = Math.floor(box.colors.length / 2);
      boxes.push(createBox(box.colors.slice(0, middle)));
      boxes.push(createBox(box.colors.slice(middle)));
    }

    return boxes.map(box => {
      let r = 0;
      let g = 0;
      let b = 0;
      for (const color of box.colors) {
        r += (color >> 16) & 255;
        g += (color >> 8) & 255;
        b += color & 255;
      }
      const count = Math.max(1, box.colors.length);
      return [Math.round(r / count), Math.round(g / count), Math.round(b / count)];
    });
  }

  function nextPowerOfTwo(value) {
    let power = 2;
    while (power < value) power *= 2;
    return power;
  }

  function padPalette(palette) {
    const size = nextPowerOfTwo(palette.length);
    const padded = palette.slice();
    while (padded.length < size) {
      padded.push([0, 0, 0]);
    }
    return padded;
  }

  async function indexFrames(frames, palette, job) {
    const indexedFrames = [];

    for (let frameIndex = 0; frameIndex < frames.length; frameIndex += 1) {
      const rgba = frames[frameIndex];
      let framePalette = null;
      let indexed;

      if (job.dither) {
        const samples = collectFrameSamples(rgba, DITHER_SAMPLE_LIMIT);
        framePalette = padPalette(medianCut(samples, QUALITY.high.colors));
        indexed = ditherFrame(rgba, framePalette, job.width, job.height);
      } else {
        const cache = new Int16Array(32768);
        cache.fill(-1);
        indexed = new Uint8Array(job.width * job.height);
        let out = 0;
        for (let i = 0; i < rgba.length; i += 4) {
          indexed[out] = nearestPaletteIndex(rgba[i], rgba[i + 1], rgba[i + 2], palette, cache, 5);
          out += 1;
        }
      }

      indexedFrames.push({ pixels: indexed, palette: framePalette });
      setStatus("색상 변환 중", 55 + 20 * (frameIndex + 1) / frames.length);
      await waitFrame();
    }

    return indexedFrames;
  }

  function clampColor(value) {
    return Math.max(0, Math.min(255, Math.round(value)));
  }

  function ditherFrame(rgba, palette, width, height) {
    const indexed = new Uint8Array(width * height);
    const cache = new Int16Array(4096);
    cache.fill(-1);

    let currentR = new Float32Array(width + 2);
    let currentG = new Float32Array(width + 2);
    let currentB = new Float32Array(width + 2);
    let nextR = new Float32Array(width + 2);
    let nextG = new Float32Array(width + 2);
    let nextB = new Float32Array(width + 2);

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const pixel = y * width + x;
        const source = pixel * 4;
        const errorIndex = x + 1;
        const r = clampColor(rgba[source] + currentR[errorIndex]);
        const g = clampColor(rgba[source + 1] + currentG[errorIndex]);
        const b = clampColor(rgba[source + 2] + currentB[errorIndex]);
        const paletteIndex = nearestPaletteIndex(r, g, b, palette, cache, 4);
        const color = palette[paletteIndex];
        indexed[pixel] = paletteIndex;

        const errorR = r - color[0];
        const errorG = g - color[1];
        const errorB = b - color[2];
        currentR[errorIndex + 1] += errorR * 7 / 16;
        currentG[errorIndex + 1] += errorG * 7 / 16;
        currentB[errorIndex + 1] += errorB * 7 / 16;
        nextR[errorIndex - 1] += errorR * 3 / 16;
        nextG[errorIndex - 1] += errorG * 3 / 16;
        nextB[errorIndex - 1] += errorB * 3 / 16;
        nextR[errorIndex] += errorR * 5 / 16;
        nextG[errorIndex] += errorG * 5 / 16;
        nextB[errorIndex] += errorB * 5 / 16;
        nextR[errorIndex + 1] += errorR / 16;
        nextG[errorIndex + 1] += errorG / 16;
        nextB[errorIndex + 1] += errorB / 16;
      }

      [currentR, nextR] = [nextR, currentR];
      [currentG, nextG] = [nextG, currentG];
      [currentB, nextB] = [nextB, currentB];
      nextR.fill(0);
      nextG.fill(0);
      nextB.fill(0);
    }

    return indexed;
  }

  function nearestPaletteIndex(r, g, b, palette, cache, bits) {
    const shift = 8 - bits;
    const key = ((r >> shift) << (bits * 2)) | ((g >> shift) << bits) | (b >> shift);
    const cached = cache[key];
    if (cached >= 0) return cached;

    let bestIndex = 0;
    let bestDistance = Infinity;
    for (let i = 0; i < palette.length; i += 1) {
      const color = palette[i];
      const dr = r - color[0];
      const dg = g - color[1];
      const db = b - color[2];
      const distance = dr * dr + dg * dg + db * db;
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = i;
      }
    }

    cache[key] = bestIndex;
    return bestIndex;
  }

  class Writer {
    constructor() {
      this.bytes = [];
    }

    byte(value) {
      this.bytes.push(value & 255);
    }

    word(value) {
      this.byte(value);
      this.byte(value >> 8);
    }

    text(value) {
      for (let i = 0; i < value.length; i += 1) {
        this.byte(value.charCodeAt(i));
      }
    }

    array(values) {
      for (const value of values) {
        this.byte(value);
      }
    }

    blob() {
      return new Blob([new Uint8Array(this.bytes)], { type: "image/gif" });
    }
  }

  function bitsNeeded(value) {
    return Math.max(1, Math.ceil(Math.log2(value + 1)));
  }

  function writeSubBlocks(writer, data) {
    for (let i = 0; i < data.length; i += 255) {
      const block = data.slice(i, i + 255);
      writer.byte(block.length);
      writer.array(block);
    }
    writer.byte(0);
  }

  function lzwEncode(indices, minCodeSize) {
    const clearCode = 1 << minCodeSize;
    const endCode = clearCode + 1;
    let nextCode = endCode + 1;
    let codeSize = minCodeSize + 1;
    let dict = new Map();
    const data = [];
    let current = 0;
    let bitCount = 0;

    const writeCode = code => {
      current |= code << bitCount;
      bitCount += codeSize;
      while (bitCount >= 8) {
        data.push(current & 255);
        current >>= 8;
        bitCount -= 8;
      }
    };

    const reset = () => {
      dict = new Map();
      nextCode = endCode + 1;
      codeSize = minCodeSize + 1;
    };

    writeCode(clearCode);
    let prefix = indices[0];

    for (let i = 1; i < indices.length; i += 1) {
      const value = indices[i];
      const key = `${prefix},${value}`;
      const found = dict.get(key);

      if (found !== undefined) {
        prefix = found;
        continue;
      }

      writeCode(prefix);
      if (nextCode < 4096) {
        dict.set(key, nextCode);
        nextCode += 1;
        // The decoder creates each dictionary entry one code later than the encoder.
        if (nextCode === (1 << codeSize) + 1 && codeSize < 12) {
          codeSize += 1;
        }
      } else {
        writeCode(clearCode);
        reset();
      }
      prefix = value;
    }

    writeCode(prefix);
    writeCode(endCode);
    if (bitCount > 0) {
      data.push(current & 255);
    }
    return data;
  }

  function encodeGif(indexedFrames, palette, job) {
    const writer = new Writer();
    const colorTableSize = nextPowerOfTwo(palette.length);
    const colorBits = bitsNeeded(colorTableSize - 1);
    const tableSizeCode = colorBits - 1;
    const delay = Math.max(2, Math.round(100 / job.fps));

    writer.text("GIF89a");
    writer.word(job.width);
    writer.word(job.height);
    writer.byte(0x80 | ((colorBits - 1) << 4) | tableSizeCode);
    writer.byte(0);
    writer.byte(0);

    for (const color of palette) {
      writer.byte(color[0]);
      writer.byte(color[1]);
      writer.byte(color[2]);
    }

    writer.byte(0x21);
    writer.byte(0xff);
    writer.byte(11);
    writer.text("NETSCAPE2.0");
    writer.byte(3);
    writer.byte(1);
    writer.word(0);
    writer.byte(0);

    for (let i = 0; i < indexedFrames.length; i += 1) {
      const frame = indexedFrames[i];
      const framePalette = frame.palette || palette;
      const frameColorTableSize = nextPowerOfTwo(framePalette.length);
      const frameColorBits = bitsNeeded(frameColorTableSize - 1);
      const frameTableSizeCode = frameColorBits - 1;
      const hasLocalPalette = Boolean(frame.palette);

      writer.byte(0x21);
      writer.byte(0xf9);
      writer.byte(4);
      writer.byte(0);
      writer.word(delay);
      writer.byte(0);
      writer.byte(0);

      writer.byte(0x2c);
      writer.word(0);
      writer.word(0);
      writer.word(job.width);
      writer.word(job.height);
      writer.byte(hasLocalPalette ? 0x80 | frameTableSizeCode : 0);

      if (hasLocalPalette) {
        for (const color of framePalette) {
          writer.byte(color[0]);
          writer.byte(color[1]);
          writer.byte(color[2]);
        }
      }

      const minCodeSize = Math.max(2, frameColorBits);
      writer.byte(minCodeSize);
      writeSubBlocks(writer, lzwEncode(frame.pixels, minCodeSize));
      setStatus("GIF 인코딩 중", 75 + 25 * (i + 1) / indexedFrames.length);
    }

    writer.byte(0x3b);
    return writer.blob();
  }

  async function makeGif() {
    try {
      resetOutput();
      const job = getJob();

      if (!job.width || !job.height) {
        throw new Error("동영상 정보를 읽지 못했습니다.");
      }

      if (job.frameCount > MAX_FRAMES) {
        throw new Error(`프레임 수가 ${job.frameCount}장입니다. FPS를 낮추거나 구간을 줄이세요.`);
      }

      const estimate = estimateSize(job);
      if (estimate !== null && estimate >= WARN_MB) {
        const ok = window.confirm(`예상 용량이 약 ${estimate.toFixed(1)}MB입니다.\n20MB를 넘을 수 있습니다.\n계속할까요?`);
        if (!ok) return;
      }

      setBusy(true);
      setStatus("준비 중", 0);
      await waitFrame();

      const frames = await captureFrames(job);
      setStatus("팔레트 생성 중", 48);
      await waitFrame();

      const palette = job.dither
        ? [[0, 0, 0], [255, 255, 255]]
        : padPalette(medianCut(collectSamples(frames, job.quality.sampleLimit), job.quality.colors));
      setStatus("색상 변환 중", 55);
      await waitFrame();

      const indexedFrames = await indexFrames(frames, palette, job);
      const blob = encodeGif(indexedFrames, palette, job);
      gifUrl = URL.createObjectURL(blob);

      const sizeMb = blob.size / MB;
      el.downloadLink.href = gifUrl;
      el.downloadLink.download = "yongyong_clip.gif";
      el.downloadLink.hidden = false;
      el.gifPreview.src = gifUrl;
      el.previewWrap.hidden = false;

      if (sizeMb > LIMIT_MB) {
        setStatus(`완료 / ${sizeMb.toFixed(1)}MB / 20MB 초과`, 100);
        window.alert(`완성된 GIF가 ${sizeMb.toFixed(1)}MB입니다.\n네이버 블로그 업로드가 불안정할 수 있습니다.`);
      } else {
        setStatus(`완료 / ${sizeMb.toFixed(1)}MB`, 100);
      }
    } catch (error) {
      setStatus("오류", 0);
      window.alert(error.message || String(error));
    } finally {
      setBusy(false);
      updateEstimate();
    }
  }

  el.fileInput.addEventListener("change", async () => {
    const file = el.fileInput.files && el.fileInput.files[0];
    if (!file) return;

    resetOutput();
    if (videoUrl) {
      URL.revokeObjectURL(videoUrl);
    }

    videoUrl = URL.createObjectURL(file);
    el.video.src = videoUrl;
    el.fileName.textContent = file.name;
    setStatus("동영상 정보 확인 중", 0);
    await once(el.video, "loadedmetadata");

    el.startInput.value = "0";
    el.endInput.value = Math.max(0, el.video.duration || 0).toFixed(1);
    el.makeButton.disabled = false;
    setStatus("대기 중", 0);
    updateEstimate();
  });

  el.setStartButton.addEventListener("click", () => {
    el.startInput.value = el.video.currentTime.toFixed(1);
    updateEstimate();
  });

  el.setEndButton.addEventListener("click", () => {
    el.endInput.value = el.video.currentTime.toFixed(1);
    updateEstimate();
  });

  el.makeButton.addEventListener("click", makeGif);

  el.ditherButton.addEventListener("click", () => {
    setDitherEnabled(!isDitherEnabled());
  });

  for (const input of [
    el.startInput,
    el.endInput,
    el.widthSelect,
    el.fpsInput,
    el.qualitySelect,
  ]) {
    input.addEventListener("input", updateEstimate);
    input.addEventListener("change", updateEstimate);
  }

  setStatus("대기 중", 0);
})();
