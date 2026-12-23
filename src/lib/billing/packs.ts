export interface CreditPack {
  id: "STARTER_50" | "CLOSET_150";
  name: string;
  credits: number;
  priceUsd: number;
  priceLabel: string;
  tagline: string;
  popular?: boolean;
}

export const CREDIT_PACKS: readonly CreditPack[] = [
  {
    id: "STARTER_50",
    name: "STARTER 50",
    credits: 50,
    priceUsd: 4.99,
    priceLabel: "$4.99",
    tagline: "50 AI Studio Steam & Remake credits (~$0.10/item)",
  },
  {
    id: "CLOSET_150",
    name: "CLOSET 150",
    credits: 150,
    priceUsd: 11.99,
    priceLabel: "$11.99",
    tagline: "150 AI Studio Steam & Remake credits (~$0.08/item)",
    popular: true,
  },
] as const;

export function getCreditPackById(id: string): CreditPack | undefined {
  return CREDIT_PACKS.find((p) => p.id === id);
}
