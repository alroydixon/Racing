export interface ScorecardRunData {
  driverName: string;
  carNumber: string | number;
  carMakeModel: string;
  drivetrain?: string;
  className?: string;
  avatarUrl?: string | null;
  carPhotoUrl?: string | null;
  eventName?: string;
  eventDate: string;
  finalTimeMs: number;
  reactionTimeMs?: number;
  trapSpeedKmh?: number | null;
  statusNote?: string;
  isValid?: boolean;
  trackLocation?: string | null;
}

function loadImageCors(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function extractCarCutoutCanvas(img: HTMLImageElement): HTMLCanvasElement {
  const maxW = 900;
  const scale = Math.min(1, maxW / img.width);
  const w = Math.round(img.width * scale);
  const h = Math.round(img.height * scale);

  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) return c;

  ctx.drawImage(img, 0, 0, w, h);
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;

  const visited = new Uint8Array(w * h);
  const queue = new Int32Array(w * h);
  let head = 0;
  let tail = 0;

  const pushIfValid = (x: number, y: number) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return;
    const idx = y * w + x;
    if (!visited[idx]) {
      visited[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < w; x++) {
    pushIfValid(x, 0);
    pushIfValid(x, 1);
  }
  for (let y = 0; y < Math.round(h * 0.68); y++) {
    pushIfValid(0, y);
    pushIfValid(w - 1, y);
  }

  const colorDist = (i1: number, i2: number) => {
    const dr = d[i1] - d[i2];
    const dg = d[i1 + 1] - d[i2 + 1];
    const db = d[i1 + 2] - d[i2 + 2];
    return Math.sqrt(dr * dr + dg * dg + db * db);
  };

  while (head < tail) {
    const idx = queue[head++];
    const x = idx % w;
    const y = (idx - x) / w;
    const p1 = idx * 4;
    d[p1 + 3] = 0;

    for (const [nx, ny] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) {
      if (nx < 0 || nx >= w || ny < 0 || ny >= h) continue;
      const nIdx = ny * w + nx;
      if (visited[nIdx]) continue;
      if (colorDist(p1, nIdx * 4) < 34) {
        visited[nIdx] = 1;
        queue[tail++] = nIdx;
      }
    }
  }

  const fadeStartY = Math.round(h * 0.78);
  for (let y = fadeStartY; y < h; y++) {
    const alphaMult = Math.max(0, 1 - (y - fadeStartY) / (h - fadeStartY));
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4 + 3;
      d[p] = Math.round(d[p] * alphaMult);
    }
  }

  ctx.putImageData(imgData, 0, 0);
  return c;
}

function drawRoundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export async function generateStoryScorecardBlob(data: ScorecardRunData): Promise<Blob | null> {
  const w = 1080;
  const h = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const SANS_HEAVY = '"Arial Black", "Helvetica Neue", Inter, system-ui, sans-serif';
  const SANS_CLEAN = '"Helvetica Neue", Inter, Arial, system-ui, sans-serif';

  ctx.fillStyle = '#06080d';
  ctx.fillRect(0, 0, w, h);

  const leftGrad = ctx.createLinearGradient(0, 0, 540, h);
  leftGrad.addColorStop(0, '#2e180b');
  leftGrad.addColorStop(0.45, '#190f09');
  leftGrad.addColorStop(1, '#07080c');
  ctx.fillStyle = leftGrad;
  ctx.fillRect(0, 0, 540, h);

  const rightGrad = ctx.createLinearGradient(540, 0, w, h);
  rightGrad.addColorStop(0, '#0a2144');
  rightGrad.addColorStop(0.45, '#07142b');
  rightGrad.addColorStop(1, '#05070b');
  ctx.fillStyle = rightGrad;
  ctx.fillRect(540, 0, 540, h);

  ctx.strokeStyle = 'rgba(56, 189, 248, 0.08)';
  ctx.lineWidth = 2;
  for (let y = 240; y < 1450; y += 64) {
    ctx.beginPath();
    ctx.moveTo(540, y);
    ctx.lineTo(w, y - 40);
    ctx.stroke();
  }

  const beamGrad = ctx.createLinearGradient(518, 0, 562, 0);
  beamGrad.addColorStop(0, 'rgba(59, 130, 246, 0)');
  beamGrad.addColorStop(0.5, 'rgba(96, 165, 250, 0.75)');
  beamGrad.addColorStop(1, 'rgba(59, 130, 246, 0)');
  ctx.fillStyle = beamGrad;
  ctx.fillRect(518, 0, 44, h);

  ctx.fillStyle = 'rgba(224, 242, 254, 0.85)';
  ctx.fillRect(539, 0, 2, h);

  drawRoundedRect(ctx, 130, 78, w - 260, 96, 20);
  ctx.fillStyle = 'rgba(8, 11, 18, 0.85)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#f8fafc';
  ctx.font = `800 22px ${SANS_CLEAN}`;
  ctx.fillText('OFFICIAL TIMING SLIP   •   EVERY THOUSANDTH COUNTS', 540, 120);

  ctx.fillStyle = '#fbbf24';
  ctx.font = `800 21px ${SANS_CLEAN}`;
  ctx.fillText(`${(data.eventName || 'ZAP TIMING SYSTEMS').toUpperCase()}   •   ${data.eventDate}`, 540, 154);

  const carImg = data.carPhotoUrl ? await loadImageCors(data.carPhotoUrl) : null;
  if (carImg) {
    const cutout = extractCarCutoutCanvas(carImg);
    const targetCarW = 880;
    const targetCarH = Math.round((cutout.height / cutout.width) * targetCarW);
    const carX = 165;
    const carY = 855 - targetCarH;

    const groundShadow = ctx.createRadialGradient(585, 835, 40, 585, 835, 390);
    groundShadow.addColorStop(0, "rgba(0, 0, 0, 0.85)");
    groundShadow.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = groundShadow;
    ctx.fillRect(180, 785, 810, 95);

    ctx.save();
    ctx.filter = "contrast(1.12) saturate(1.18)";
    ctx.drawImage(cutout, carX, carY, targetCarW, targetCarH);
    ctx.restore();
  }

  const avatarImg = data.avatarUrl ? await loadImageCors(data.avatarUrl) : null;
  const avX = 235;
  const avY = 395;
  const avR = 148;

  if (avatarImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(avX, avY, avR, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();

    const scale = Math.max((avR * 2) / avatarImg.width, (avR * 2) / avatarImg.height);
    const dw = avatarImg.width * scale;
    const dh = avatarImg.height * scale;
    ctx.drawImage(avatarImg, avX - dw / 2, avY - dh / 2, dw, dh);
    ctx.restore();

    ctx.save();
    ctx.shadowColor = "rgba(59, 130, 246, 0.65)";
    ctx.shadowBlur = 20;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.85)";
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(avX, avY, avR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  } else if (!carImg) {
    ctx.fillStyle = "#0b101b";
    ctx.beginPath();
    ctx.arc(540, 575, 245, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(96, 165, 250, 0.55)";
    ctx.lineWidth = 5;
    ctx.stroke();
    ctx.fillStyle = "#ffffff";
    ctx.font = `italic 900 138px ${SANS_HEAVY}`;
    ctx.fillText(`#${data.carNumber}`, 540, 622);
  }

  drawRoundedRect(ctx, 76, 895, w - 152, 185, 24);
  ctx.fillStyle = 'rgba(8, 11, 18, 0.90)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#60a5fa';
  ctx.font = `800 22px ${SANS_CLEAN}`;
  ctx.fillText(`CAR #${data.carNumber}   •   ${(data.className || 'OPEN CLASS').toUpperCase()}`, 540, 942);

  ctx.fillStyle = '#ffffff';
  ctx.font = `italic 900 58px ${SANS_HEAVY}`;
  ctx.fillText(data.driverName.toUpperCase(), 540, 1008);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = `700 28px ${SANS_CLEAN}`;
  ctx.fillText(`${data.carMakeModel.toUpperCase()}${data.drivetrain ? ` (${data.drivetrain})` : ''}`, 540, 1054);

  const cardX = 76;
  const cardY = 1105;
  const cardW = w - 152;
  const cardH = 385;

  drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 28);
  ctx.fillStyle = 'rgba(7, 10, 16, 0.94)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const valid = data.isValid !== false;
  ctx.fillStyle = valid ? '#10b981' : '#ef4444';
  ctx.fillRect(cardX + 36, cardY, cardW - 72, 5);

  ctx.fillStyle = '#94a3b8';
  ctx.font = `800 20px ${SANS_CLEAN}`;
  ctx.fillText('OFFICIAL ELAPSED TIME', 540, cardY + 46);

  const elapsedSec = (data.finalTimeMs / 1000).toFixed(3);
  ctx.save();
  ctx.font = `italic 900 142px ${SANS_HEAVY}`;
  ctx.shadowColor = valid ? "rgba(132, 204, 22, 0.95)" : "rgba(239, 68, 68, 0.9)";
  ctx.shadowBlur = 28;
  ctx.lineWidth = 8;
  ctx.strokeStyle = valid ? "#84cc16" : "#ef4444";
  ctx.strokeText(`${elapsedSec}s`, 540, cardY + 182);
  ctx.shadowBlur = 0;
  ctx.fillStyle = "#ffffff";
  ctx.fillText(`${elapsedSec}s`, 540, cardY + 182);
  ctx.restore();

  const boxY = cardY + 225;
  const boxH = 112;
  const gap = 18;
  const innerW = cardW - 64;
  const boxW = (innerW - gap * 2) / 3;

  const rtSec = data.reactionTimeMs !== undefined ? `${(data.reactionTimeMs / 1000).toFixed(3)}s` : '0.000s';
  const speedText = data.trapSpeedKmh ? `${data.trapSpeedKmh} KM/H` : '—';
  const statusText = (data.statusNote || (valid ? 'OFFICIAL' : 'INVALID')).toUpperCase();

  const stats = [
    { label: 'REACTION', value: rtSec, color: '#f8fafc' },
    { label: 'TRAP SPEED', value: speedText, color: '#fbbf24' },
    { label: 'RESULT', value: statusText, color: valid ? '#34d399' : '#f87171' },
  ];

  stats.forEach((st, idx) => {
    const bx = cardX + 32 + idx * (boxW + gap);
    drawRoundedRect(ctx, bx, boxY, boxW, boxH, 16);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.04)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.fillStyle = '#94a3b8';
    ctx.font = `700 18px ${SANS_CLEAN}`;
    ctx.fillText(st.label, bx + boxW / 2, boxY + 38);

    ctx.fillStyle = st.color;
    ctx.font = `italic 900 32px ${SANS_HEAVY}`;
    ctx.fillText(st.value, bx + boxW / 2, boxY + 84);
  });

  if (data.trackLocation) {
    ctx.fillStyle = '#7dd3fc';
    ctx.font = `700 20px ${SANS_CLEAN}`;
    ctx.fillText(data.trackLocation.toUpperCase(), 540, cardY + 366);
  }

  drawRoundedRect(ctx, 185, 1535, w - 370, 175, 28);
  ctx.fillStyle = 'rgba(7, 10, 16, 0.94)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.15)';
  ctx.lineWidth = 2;
  ctx.stroke();

  const logoY = 1622;

  ctx.save();
  ctx.shadowColor = "rgba(255, 255, 255, 0.85)";
  ctx.shadowBlur = 18;
  ctx.lineJoin = "round";
  ctx.lineWidth = 4;
  ctx.strokeStyle = "#ffffff";

  // Aerodynamic Blue "Z" Path
  ctx.beginPath();
  ctx.moveTo(232, logoY - 46);
  ctx.lineTo(378, logoY - 46);
  ctx.quadraticCurveTo(392, logoY - 46, 385, logoY - 30);
  ctx.lineTo(378, logoY - 16);
  ctx.lineTo(298, logoY + 22);
  ctx.lineTo(362, logoY + 22);
  ctx.lineTo(348, logoY + 52);
  ctx.lineTo(218, logoY + 52);
  ctx.quadraticCurveTo(204, logoY + 52, 211, logoY + 36);
  ctx.lineTo(220, logoY + 18);
  ctx.lineTo(300, logoY - 18);
  ctx.lineTo(220, logoY - 18);
  ctx.closePath();
  ctx.fillStyle = "#2563eb";
  ctx.fill();
  ctx.stroke();

  // Interlocking Crimson Red "T" Path
  ctx.beginPath();
  ctx.moveTo(356, logoY - 46);
  ctx.lineTo(482, logoY - 46);
  ctx.lineTo(470, logoY - 16);
  ctx.lineTo(426, logoY - 16);
  ctx.lineTo(398, logoY + 52);
  ctx.lineTo(356, logoY + 52);
  ctx.lineTo(384, logoY - 16);
  ctx.lineTo(342, logoY - 16);
  ctx.closePath();
  ctx.fillStyle = "#dc2626";
  ctx.fill();
  ctx.stroke();
  ctx.restore();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = `italic 900 52px ${SANS_HEAVY}`;
  ctx.fillText('ZAP', 495, logoY - 4);
  ctx.fillText('TIMING', 495, logoY + 48);

  ctx.textAlign = 'center';
  ctx.fillStyle = '#94a3b8';
  ctx.font = `700 21px ${SANS_CLEAN}`;
  ctx.fillText('ZAPTIMING.VERCEL.APP   •   LIVE TELEMETRY & RESULTS', 540, 1825);

  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
}

export async function shareOrDownloadStoryScorecard(data: ScorecardRunData) {
  const blob = await generateStoryScorecardBlob(data);
  if (!blob) return;

  const fileName = `ZAP-Timing-Car${data.carNumber}-${(data.finalTimeMs / 1000).toFixed(3)}s.png`;
  const file = new File([blob], fileName, { type: 'image/png' });

  if (typeof navigator !== 'undefined' && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({
        files: [file],
        title: `ZAP Timing — #${data.carNumber} ${data.driverName}`,
        text: `Official Pass: ${(data.finalTimeMs / 1000).toFixed(3)}s${data.trapSpeedKmh ? ` @ ${data.trapSpeedKmh} km/h` : ''} — ZAP Timing Systems`,
      });
      return;
    } catch {}
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function shareScorecardToWhatsApp(data: ScorecardRunData) {
  const elapsedSec = (data.finalTimeMs / 1000).toFixed(3);
  const rtSec = data.reactionTimeMs !== undefined ? ` | RT: ${(data.reactionTimeMs / 1000).toFixed(3)}s` : "";
  const speedPart = data.trapSpeedKmh ? ` @ ${data.trapSpeedKmh} km/h` : "";
  const msg = `🏁 *ZAP TIMING SYSTEMS*\n*#${data.carNumber} ${data.driverName}* (${data.carMakeModel})\n⏱️ Official Time: *${elapsedSec}s*${speedPart}${rtSec}\n📊 Live Results: https://vercel.app`;

  await shareOrDownloadStoryScorecard(data);
  const waUrl = "https://" + "https://whatsapp.com" + encodeURIComponent(msg);
  window.open(waUrl, "_blank", "noopener,noreferrer");
}
