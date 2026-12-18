export interface ScorecardRunData {
  driverName: string;
  carNumber: string | number;
  carMakeModel: string;
  drivetrain?: string;
  className?: string;
  avatarUrl?: string | null;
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

export async function generateStoryScorecardBlob(data: ScorecardRunData): Promise<Blob | null> {
  const w = 1080;
  const h = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  // 1. Base dark background
  ctx.fillStyle = '#07090e';
  ctx.fillRect(0, 0, w, h);

  // 2. Left Half: Warm Studio / Garage Amber Tone (x: 0 -> 540)
  const leftGrad = ctx.createLinearGradient(0, 0, 540, h);
  leftGrad.addColorStop(0, '#2a180d');
  leftGrad.addColorStop(0.5, '#1b110b');
  leftGrad.addColorStop(1, '#09090b');
  ctx.fillStyle = leftGrad;
  ctx.fillRect(0, 0, 540, h);

  // 3. Right Half: Cool Cobalt Racing Cockpit Tone (x: 540 -> 1080)
  const rightGrad = ctx.createLinearGradient(540, 0, w, h);
  rightGrad.addColorStop(0, '#0b1e3b');
  rightGrad.addColorStop(0.5, '#071326');
  rightGrad.addColorStop(1, '#05070c');
  ctx.fillStyle = rightGrad;
  ctx.fillRect(540, 0, 540, h);

  // 4. Subtle racing grid & speed lines on right half
  ctx.strokeStyle = 'rgba(56, 189, 248, 0.12)';
  ctx.lineWidth = 2;
  for (let y = 260; y < 1450; y += 70) {
    ctx.beginPath();
    ctx.moveTo(540, y);
    ctx.lineTo(w, y - 45);
    ctx.stroke();
  }

  // 5. Center Split Portrait / Emblem Composition
  const avatarImg = data.avatarUrl ? await loadImageCors(data.avatarUrl) : null;
  if (avatarImg) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(540, 620, 290, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();

    // Draw driver photo centered
    const scale = Math.max(580 / avatarImg.width, 580 / avatarImg.height);
    const dw = avatarImg.width * scale;
    const dh = avatarImg.height * scale;
    ctx.drawImage(avatarImg, 540 - dw / 2, 620 - dh / 2, dw, dh);

    // Apply warm tint on left half & cool blue racing visor tint on right half
    ctx.fillStyle = 'rgba(245, 158, 11, 0.16)';
    ctx.fillRect(250, 330, 290, 580);
    ctx.fillStyle = 'rgba(37, 99, 235, 0.28)';
    ctx.fillRect(540, 330, 290, 580);
    ctx.restore();

    // Crisp outer ring
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(540, 620, 290, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    // High-contrast racing number medallion if no avatar uploaded
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.beginPath();
    ctx.arc(540, 620, 250, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(59, 130, 246, 0.5)';
    ctx.lineWidth = 6;
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'italic 900 150px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`#${data.carNumber}`, 540, 670);
  }

  // 6. Glowing Vertical Center Split Laser Beam (x = 540)
  const beamGrad = ctx.createLinearGradient(524, 0, 556, 0);
  beamGrad.addColorStop(0, 'rgba(59, 130, 246, 0)');
  beamGrad.addColorStop(0.5, 'rgba(96, 165, 250, 0.95)');
  beamGrad.addColorStop(1, 'rgba(59, 130, 246, 0)');
  ctx.fillStyle = beamGrad;
  ctx.fillRect(524, 0, 32, h);

  ctx.fillStyle = '#e0f2fe';
  ctx.fillRect(538, 0, 4, h);

  // 7. Top Poster Tagline (Movie-poster style uppercase tracked text)
  ctx.textAlign = 'center';
  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'italic 700 26px sans-serif';
  ctx.fillText('OFFICIAL TIMING SLIP  •  EVERY THOUSANDTH COUNTS', 540, 120);

  ctx.fillStyle = '#fbbf24';
  ctx.font = '800 24px monospace';
  ctx.fillText(
    `${(data.eventName || 'ZAP TIMING SYSTEMS').toUpperCase()}  |  ${data.eventDate}`,
    540,
    165
  );

  // 8. Driver & Vehicle Billing Block (Above Main Time)
  ctx.fillStyle = '#94a3b8';
  ctx.font = '800 24px sans-serif';
  ctx.fillText(
    `CAR #${data.carNumber}   •   ${(data.className || 'OPEN CLASS').toUpperCase()}`,
    540,
    995
  );

  ctx.fillStyle = '#ffffff';
  ctx.font = 'italic 900 62px sans-serif';
  ctx.fillText(data.driverName.toUpperCase(), 540, 1070);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = '700 32px sans-serif';
  ctx.fillText(
    `${data.carMakeModel.toUpperCase()}${data.drivetrain ? ` (${data.drivetrain})` : ''}`,
    540,
    1122
  );

  // 9. Hero Elapsed Time & Trap Speed Telemetry Card
  const cardX = 80;
  const cardY = 1175;
  const cardW = w - 160;
  const cardH = 310;

  ctx.fillStyle = 'rgba(9, 12, 18, 0.88)';
  ctx.fillRect(cardX, cardY, cardW, cardH);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.lineWidth = 2;
  ctx.strokeRect(cardX, cardY, cardW, cardH);

  // Official Time (Hero Figure)
  const elapsedSec = (data.finalTimeMs / 1000).toFixed(3);
  const valid = data.isValid !== false;
  ctx.fillStyle = valid ? '#34d399' : '#f87171';
  ctx.font = 'italic 900 132px monospace';
  ctx.fillText(`${elapsedSec}s`, 540, cardY + 145);

  // Sub-metrics row: Reaction Time | Trap Speed | Status
  const rtSec = data.reactionTimeMs !== undefined ? `${(data.reactionTimeMs / 1000).toFixed(3)}s` : '0.000s';
  const speedText = data.trapSpeedKmh ? `${data.trapSpeedKmh} KM/H` : 'OFFICIAL PASS';
  const statusText = (data.statusNote || (valid ? 'VALID RUN' : 'INVALID')).toUpperCase();

  ctx.fillStyle = '#fbbf24';
  ctx.font = '800 30px monospace';
  ctx.fillText(`RT ${rtSec}   |   ${speedText}   |   ${statusText}`, 540, cardY + 225);

  if (data.trackLocation) {
    ctx.fillStyle = '#7dd3fc';
    ctx.font = '700 24px sans-serif';
    ctx.fillText(data.trackLocation.toUpperCase(), 540, cardY + 275);
  }

  // 10. Custom Interlocking "ZT" (ZAP TIMING) Emblem + Bold Italic Title
  const logoY = 1615;
  // Blue "Z" swoosh block
  ctx.fillStyle = '#2563eb';
  ctx.beginPath();
  ctx.moveTo(220, logoY - 55);
  ctx.lineTo(355, logoY - 55);
  ctx.lineTo(335, logoY - 22);
  ctx.lineTo(270, logoY - 22);
  ctx.lineTo(335, logoY + 35);
  ctx.lineTo(320, logoY + 65);
  ctx.lineTo(195, logoY + 65);
  ctx.lineTo(215, logoY + 32);
  ctx.lineTo(278, logoY + 32);
  ctx.lineTo(212, logoY - 25);
  ctx.closePath();
  ctx.fill();

  // Crimson Red "T" interlocking bar
  ctx.fillStyle = '#dc2626';
  ctx.beginPath();
  ctx.moveTo(315, logoY - 55);
  ctx.lineTo(435, logoY - 55);
  ctx.lineTo(422, logoY - 20);
  ctx.lineTo(382, logoY - 20);
  ctx.lineTo(352, logoY + 65);
  ctx.lineTo(312, logoY + 65);
  ctx.lineTo(342, logoY - 20);
  ctx.lineTo(302, logoY - 20);
  ctx.closePath();
  ctx.fill();

  // Stacked "ZAP / TIMING" title beside emblem
  ctx.textAlign = 'left';
  ctx.fillStyle = '#ffffff';
  ctx.font = 'italic 900 58px sans-serif';
  ctx.fillText('ZAP', 455, logoY - 2);
  ctx.fillText('TIMING', 455, logoY + 56);

  // Bottom footer line
  ctx.textAlign = 'center';
  ctx.fillStyle = '#94a3b8';
  ctx.font = '700 22px monospace';
  ctx.fillText('ZAPTIMING.VERCEL.APP  •  LIVE TELEMETRY & RESULTS', 540, 1835);

  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), 'image/png'));
}

export async function shareOrDownloadStoryScorecard(data: ScorecardRunData) {
  const blob = await generateStoryScorecardBlob(data);
  if (!blob) return;

  const fileName = `ZAP-Timing-Car${data.carNumber}-${(data.finalTimeMs / 1000).toFixed(3)}s.png`;
  const file = new File([blob], fileName, { type: 'image/png' });

  // Use native mobile share sheet (Instagram Story / WhatsApp) if supported
  if (typeof navigator !== 'undefined' && navigator.canShare && navigator.canShare({ files: [file] })) {
    try {
      await navigator.share({
        files: [file],
        title: `ZAP Timing — #${data.carNumber} ${data.driverName}`,
        text: `Official Pass: ${(data.finalTimeMs / 1000).toFixed(3)}s${data.trapSpeedKmh ? ` @ ${data.trapSpeedKmh} km/h` : ''} — ZAP Timing Systems`,
      });
      return;
    } catch {
      // Fall back to direct PNG download if user cancels share sheet
    }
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
