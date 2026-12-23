"use client";

import React, { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { OutfitStudio } from "@/components/studio/OutfitStudio";
import type { OutfitDTO } from "@/lib/domain/schemas";

export default function EditOutfitStudioPage() {
  const params = useParams<{ id: string }>();
  const [outfit, setOutfit] = useState<OutfitDTO | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch(`/api/outfits/${params.id}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data?.outfit) setOutfit(data.outfit);
      })
      .finally(() => setLoading(false));
  }, [params.id]);

  if (loading) return <div className="p-6 font-mono text-xs uppercase">LOADING OUTFIT...</div>;
  if (!outfit) return <div className="p-6 font-mono text-xs uppercase">OUTFIT NOT FOUND.</div>;

  return <OutfitStudio initialOutfit={outfit} />;
}
