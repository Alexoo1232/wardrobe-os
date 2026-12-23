import { MAX_HINT_LENGTH } from "@/lib/domain/constants";

export function buildStudioRemakePrompt(
  categoryHint?: string | null,
  userHint?: string | null,
  nativeTransparency = true
): string {
  const category = (categoryHint ?? "").toUpperCase();

  let framingDirective: string;
  if (category === "FOOTWEAR") {
    framingDirective =
      "Present this exact footwear item in a crisp, clean 3/4 side profile studio shot showing its exact sole, laces, stitching, and silhouette.";
  } else if (category === "HEADWEAR" || category === "ACCESSORY") {
    framingDirective =
      "Present this exact item upright in a crisp, clean 3/4 front studio view showing its exact structure, hardware, and surface details.";
  } else if (
    category === "TOP" ||
    category === "OUTERWEAR" ||
    category === "BOTTOM" ||
    category === "ONE_PIECE"
  ) {
    framingDirective =
      "Present this exact garment as a symmetrical, freshly steamed, wrinkle-free, brand-new studio e-commerce product shot (clean front ghost-mannequin / structured flat-lay) with sleeves, legs, and hems aligned cleanly.";
  } else {
    framingDirective =
      "Present this exact item in its ideal uniform studio catalog pose: symmetrical freshly steamed flat-lay / front ghost-mannequin for tops, outerwear, bottoms, and one-pieces; crisp 3/4 side profile for footwear; crisp 3/4 front view for headwear, bags, and accessories.";
  }

  const backgroundDirective = nativeTransparency
    ? "BACKGROUND: Native transparent RGBA PNG background with zero backdrop color, zero checkerboard, and zero cast shadows."
    : "BACKGROUND: Solid flat matte neutral stone studio backdrop (#EAEAE3) with zero gradient, floor seam, or cast shadows.";

  const parts = [
    "STRICT PHOTO-EDITING TASK (DO NOT INVENT A NEW GARMENT): Edit the attached reference photograph so the output depicts the EXACT SAME physical garment from the photo, freshly steamed and restaged as a clean e-commerce studio asset.",
    framingDirective,
    "FIDELITY: Preserve 100% of the real garment's exact color, dye wash, fabric weave and texture, stitching, logos, graphics, embroidery, typography, buttons, zippers, pockets, collar, and hardware in their exact placement.",
    "REMOVE ONLY: wrinkles, heavy creases, hangers, hands, body parts, tags, lint, props, and all room background clutter.",
    "LIGHTING & FRAMING: Soft diffused front studio lighting with zero cast shadows or harsh glare; centered upright with ~10% breathing margin on all four sides.",
    backgroundDirective,
  ];

  const cleanHint = userHint?.trim().slice(0, MAX_HINT_LENGTH);
  if (cleanHint) {
    parts.push(`User correction hint: ${cleanHint}`);
  }

  return parts.join(" ");
}
