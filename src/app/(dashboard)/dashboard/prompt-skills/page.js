"use client";

import { useState, useEffect } from "react";
import { Card, Toggle } from "@/shared/components";

const SKILLS = [
  {
    id: "uiuxPro",
    settingKey: "uiuxProEnabled",
    name: "UI/UX Pro Max",
    href: "https://github.com/nextlevelbuilder/ui-ux-pro-max-skill",
    icon: "palette",
    description:
      "Design intelligence checklist: accessibility, touch targets, responsive layout, typography/color tokens, motion and forms.",
  },
  {
    id: "impeccable",
    settingKey: "impeccableEnabled",
    name: "Impeccable",
    href: "https://github.com/pbakaus/impeccable",
    icon: "design_services",
    description:
      "Design craft: surface modes, critique/audit ranking, token discipline, typography, spacing rhythm and motion rules.",
  },
  {
    id: "unslop",
    settingKey: "unslopEnabled",
    name: "Unslop",
    href: "https://github.com/heydamir/unslop",
    icon: "cleaning_services",
    description:
      "Remove AI-looking UI: direction from the product, then spacing, color, icons, copy, type, layout, details and motion passes. Adapted from unslop by Damir Sokolovsky (CC BY 4.0).",
  },
];

export default function PromptSkillsPage() {
  const [enabled, setEnabled] = useState({
    uiuxPro: false,
    impeccable: false,
    unslop: false,
  });

  useEffect(() => {
    fetch("/api/settings")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) return;
        setEnabled({
          uiuxPro: !!data.uiuxProEnabled,
          impeccable: !!data.impeccableEnabled,
          unslop: !!data.unslopEnabled,
        });
      })
      .catch(() => {});
  }, []);

  const toggleSkill = async (skill, value) => {
    setEnabled((prev) => ({ ...prev, [skill.id]: value }));
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [skill.settingKey]: value }),
      });
      if (!res.ok) throw new Error("Failed to update setting");
    } catch (error) {
      console.log("Error updating skill setting:", error);
      setEnabled((prev) => ({ ...prev, [skill.id]: !value }));
    }
  };

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <Card padding="md">
        <h2 className="text-lg font-semibold flex items-center gap-2">
          <span className="material-symbols-outlined text-primary">
            auto_awesome
          </span>
          Skills
        </h2>
        <p className="text-sm text-text-muted mt-1">
          Enabled skills are injected into the system prompt of every routed
          request. They apply to all providers and clients; disable them when
          not doing UI/UX work.
        </p>
      </Card>

      <div className="space-y-2">
        {SKILLS.map((skill) => (
          <Card key={skill.id} padding="md">
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="material-symbols-outlined text-[18px] text-primary">
                    {skill.icon}
                  </span>
                  <a
                    href={skill.href}
                    target="_blank"
                    rel="noreferrer"
                    className="font-semibold text-sm text-text-main hover:text-primary inline-flex items-center gap-1"
                  >
                    {skill.name}
                    <span className="material-symbols-outlined text-[14px]">
                      open_in_new
                    </span>
                  </a>
                </div>
                <p className="text-xs text-text-muted mt-1">
                  {skill.description}
                </p>
              </div>
              <Toggle
                checked={enabled[skill.id]}
                onChange={() => toggleSkill(skill, !enabled[skill.id])}
              />
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
