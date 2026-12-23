import sharp from "sharp";
import type { GarmentCategory } from "@/lib/domain/constants";

function darkenHex(hex: string, factor = 0.72): string {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return "#222222";
  const r = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(0, 2), 16) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(2, 4), 16) * factor)));
  const b = Math.max(0, Math.min(255, Math.round(parseInt(clean.slice(4, 6), 16) * factor)));
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

function isLightHex(hex: string): boolean {
  const clean = hex.replace("#", "");
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 180;
}

function buildGarmentSvg(category: GarmentCategory, hex: string, accentHex?: string): string {
  const fill = hex;
  const shade = darkenHex(hex, 0.8);
  const deep = darkenHex(hex, 0.62);
  const stroke = isLightHex(hex) ? "#222222" : "#0A0A0A";
  const detail = accentHex ?? (isLightHex(hex) ? "#999999" : "#D8D8D2");

  let shape = "";
  switch (category) {
    case "TOP":
      shape = `
        <path d="M290 190 L120 300 L195 435 L275 375 L275 830 L749 830 L749 375 L829 435 L904 300 L734 190 L615 160 C585 245 439 245 409 160 Z"
          fill="${fill}" stroke="${stroke}" stroke-width="14" stroke-linejoin="round"/>
        <path d="M409 160 C439 245 585 245 615 160 C570 195 454 195 409 160 Z"
          fill="${shade}" stroke="${stroke}" stroke-width="10"/>
        <path d="M425 225 C460 270 564 270 599 225" fill="none" stroke="${stroke}" stroke-width="10"/>
        <rect x="462" y="255" width="100" height="24" fill="${detail}" opacity="0.5"/>
        <path d="M275 785 L749 785" stroke="${shade}" stroke-width="26"/>
        <path d="M275 790 L749 790" stroke="${stroke}" stroke-width="6"/>
      `;
      break;
    case "OUTERWEAR":
      shape = `
        <path d="M285 170 L105 295 L155 720 L250 725 L268 410 L268 855 L756 855 L756 410 L774 725 L869 720 L919 295 L739 170 L615 135 C580 185 444 185 409 135 Z"
          fill="${fill}" stroke="${stroke}" stroke-width="14" stroke-linejoin="round"/>
        <polygon points="409,135 512,300 455,345 365,205" fill="${shade}" stroke="${stroke}" stroke-width="10"/>
        <polygon points="615,135 512,300 569,345 659,205" fill="${shade}" stroke="${stroke}" stroke-width="10"/>
        <line x1="512" y1="300" x2="512" y2="855" stroke="${stroke}" stroke-width="12"/>
        <rect x="330" y="540" width="115" height="90" fill="${shade}" stroke="${stroke}" stroke-width="8"/>
        <rect x="579" y="540" width="115" height="90" fill="${shade}" stroke="${stroke}" stroke-width="8"/>
        <circle cx="486" cy="405" r="11" fill="${detail}" stroke="${stroke}" stroke-width="4"/>
        <circle cx="486" cy="515" r="11" fill="${detail}" stroke="${stroke}" stroke-width="4"/>
        <circle cx="486" cy="625" r="11" fill="${detail}" stroke="${stroke}" stroke-width="4"/>
      `;
      break;
    case "BOTTOM":
      shape = `
        <path d="M265 135 L759 135 L795 885 L565 885 L512 425 L459 885 L229 885 Z"
          fill="${fill}" stroke="${stroke}" stroke-width="14" stroke-linejoin="round"/>
        <rect x="265" y="135" width="494" height="72" fill="${shade}" stroke="${stroke}" stroke-width="10"/>
        <line x1="512" y1="207" x2="512" y2="425" stroke="${stroke}" stroke-width="10"/>
        <rect x="345" y="140" width="16" height="62" fill="${deep}"/>
        <rect x="663" y="140" width="16" height="62" fill="${deep}"/>
        <circle cx="512" cy="171" r="12" fill="${detail}" stroke="${stroke}" stroke-width="4"/>
        <path d="M270 265 Q340 285 350 375" fill="none" stroke="${stroke}" stroke-width="9"/>
        <path d="M754 265 Q684 285 674 375" fill="none" stroke="${stroke}" stroke-width="9"/>
        <line x1="395" y1="220" x2="355" y2="875" stroke="${shade}" stroke-width="6" opacity="0.65"/>
        <line x1="629" y1="220" x2="669" y2="875" stroke="${shade}" stroke-width="6" opacity="0.65"/>
      `;
      break;
    case "ONE_PIECE":
      shape = `
        <path d="M350 130 L405 130 L425 275 L599 275 L619 130 L674 130 L690 400 L825 890 L199 890 L334 400 Z"
          fill="${fill}" stroke="${stroke}" stroke-width="14" stroke-linejoin="round"/>
        <rect x="334" y="385" width="356" height="44" fill="${shade}" stroke="${stroke}" stroke-width="10"/>
        <path d="M405 130 C435 280 589 280 619 130" fill="none" stroke="${stroke}" stroke-width="10"/>
        <path d="M410 429 L335 882" stroke="${shade}" stroke-width="8" opacity="0.5"/>
        <path d="M614 429 L689 882" stroke="${shade}" stroke-width="8" opacity="0.5"/>
      `;
      break;
    case "FOOTWEAR":
      shape = `
        <path d="M125 655 L145 450 L315 390 L420 495 L635 485 C775 490 885 550 895 655 Z"
          fill="${fill}" stroke="${stroke}" stroke-width="14" stroke-linejoin="round"/>
        <path d="M115 650 L908 650 L900 740 L125 740 Z"
          fill="#F4F4EE" stroke="${stroke}" stroke-width="14" stroke-linejoin="round"/>
        <path d="M430 500 L560 555 M490 492 L600 540 M550 490 L645 528" stroke="${detail}" stroke-width="12" stroke-linecap="round"/>
        <path d="M210 610 C310 560 440 585 535 650" fill="none" stroke="${shade}" stroke-width="14"/>
        <line x1="120" y1="695" x2="904" y2="695" stroke="${stroke}" stroke-width="8"/>
      `;
      break;
    case "HEADWEAR":
      shape = `
        <path d="M225 585 C225 315 415 245 545 245 C705 245 795 365 805 585 Z"
          fill="${fill}" stroke="${stroke}" stroke-width="14" stroke-linejoin="round"/>
        <path d="M180 585 L845 585 C885 620 875 680 795 695 C610 720 420 715 235 665 C180 650 155 615 180 585 Z"
          fill="${shade}" stroke="${stroke}" stroke-width="14" stroke-linejoin="round"/>
        <path d="M512 245 L512 585" stroke="${stroke}" stroke-width="9"/>
        <path d="M512 245 C390 340 345 450 335 585" fill="none" stroke="${stroke}" stroke-width="8"/>
        <circle cx="512" cy="245" r="22" fill="${deep}" stroke="${stroke}" stroke-width="10"/>
        <rect x="445" y="455" width="134" height="58" fill="${detail}" stroke="${stroke}" stroke-width="8"/>
      `;
      break;
    case "ACCESSORY":
    default:
      shape = `
        <path d="M370 360 C370 155 654 155 654 360" fill="none" stroke="${stroke}" stroke-width="26" stroke-linecap="round"/>
        <path d="M370 360 C370 155 654 155 654 360" fill="none" stroke="${shade}" stroke-width="12" stroke-linecap="round"/>
        <polygon points="225,355 799,355 835,850 189,850"
          fill="${fill}" stroke="${stroke}" stroke-width="14" stroke-linejoin="round"/>
        <rect x="255" y="395" width="514" height="415" fill="none" stroke="${shade}" stroke-width="8" stroke-dasharray="16 12"/>
        <rect x="370" y="510" width="284" height="120" fill="${shade}" stroke="${stroke}" stroke-width="10"/>
        <line x1="410" y1="570" x2="614" y2="570" stroke="${detail}" stroke-width="10"/>
      `;
      break;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024">${shape}</svg>`;
}

export async function renderStudioGarmentPng(
  category: GarmentCategory,
  colorHex: string,
  accentHex?: string
): Promise<Buffer> {
  const svg = buildGarmentSvg(category, colorHex, accentHex);
  return sharp(Buffer.from(svg))
    .resize(1024, 1024, { fit: "contain", background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();
}

export async function renderMockRawPhotoJpeg(
  category: GarmentCategory,
  colorHex: string
): Promise<Buffer> {
  const garment = await renderStudioGarmentPng(category, colorHex);
  return sharp({
    create: {
      width: 1024,
      height: 1280,
      channels: 4,
      background: { r: 214, g: 210, b: 200, alpha: 1 },
    },
  })
    .composite([{ input: garment, gravity: "center" }])
    .jpeg({ quality: 88 })
    .toBuffer();
}
