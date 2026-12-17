function buildLensMap(width, height, radius, bezelWidth) {
  const w = Math.max(40, Math.round(width));
  const h = Math.max(40, Math.round(height));
  const rLimit = Math.min(radius, w / 2, h / 2);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(w, h);
  const data = img.data;

  const halfW = w / 2;
  const halfH = h / 2;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x - halfW;
      const py = y - halfH;

      const qx = Math.abs(px) - (halfW - rLimit);
      const qy = Math.abs(py) - (halfH - rLimit);

      const outDist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
      const inDist = Math.min(Math.max(qx, qy), 0);
      const sdf = outDist + inDist - rLimit;

      const distFromEdge = -sdf;
      let r = 128;
      let g = 128;

      if (distFromEdge > 0 && distFromEdge < bezelWidth) {
        const t = 1 - distFromEdge / bezelWidth;
        const bend = Math.pow(t, 2.2);

        const nx =
          qx > qy
            ? Math.sign(px)
            : qx > 0
              ? Math.sign(px) * (qx / (outDist || 1))
              : 0;
        const ny =
          qy >= qx
            ? Math.sign(py)
            : qy > 0
              ? Math.sign(py) * (qy / (outDist || 1))
              : 0;

        r = Math.max(0, Math.min(255, Math.round(128 + nx * bend * 127)));
        g = Math.max(0, Math.min(255, Math.round(128 + ny * bend * 127)));
      }

      const idx = (y * w + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = 128;
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL("image/png");
}

function initGlassEffects({
  width = 340,
  height = 220,
  radius = 38,
  bezelWidth = 26,
  refractionStrength = 34,
  targetSelector = "main",
} = {}) {
  const svgNS = "http://www.w3.org/2000/svg";
  let svg = document.getElementById("glass-svg-filters");
  if (!svg) {
    svg = document.createElementNS(svgNS, "svg");
    svg.id = "glass-svg-filters";
    svg.setAttribute(
      "style",
      "position: absolute; width: 0; height: 0; pointer-events: none;",
    );
    svg.setAttribute("aria-hidden", "true");
    svg.innerHTML = `
      <defs>
        <filter id="ios-clear-refract" x="0%" y="0%" width="100%" height="100%" color-interpolation-filters="sRGB">
          <feImage id="ios-clear-lens-map" href="" result="lensMap" preserveAspectRatio="none" />
          <feDisplacementMap
            in="SourceGraphic"
            in2="lensMap"
            scale="${refractionStrength}"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
        <filter id="frosted-noise">
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" stitchTiles="stitch" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
      </defs>
    `;
    document.body.appendChild(svg);
  }

  const feImage = document.getElementById("ios-clear-lens-map");
  const update = (w, h, r) => {
    const mapUrl = buildLensMap(w, h, r, bezelWidth);
    feImage.setAttribute("href", mapUrl);
  };

  update(width, height, radius);

  const target = targetSelector && document.querySelector(targetSelector);
  if (target && typeof ResizeObserver !== "undefined") {
    let lastW = 0;
    let lastH = 0;
    let lastR = 0;
    const ro = new ResizeObserver(() => {
      const rect = target.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) return;
      const cs = getComputedStyle(target);
      const r = parseFloat(cs.borderTopLeftRadius) || radius;
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      if (w === lastW && h === lastH && r === lastR) return;
      lastW = w;
      lastH = h;
      lastR = r;
      update(w, h, r);
    });
    ro.observe(target);
  }
}

window.initGlassEffects = initGlassEffects;
if (document.currentScript?.dataset.auto !== "false") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () =>
      initGlassEffects({ bezelWidth: 22, refractionStrength: 32 }),
    );
  } else {
    initGlassEffects({ bezelWidth: 22, refractionStrength: 32 });
  }
}
