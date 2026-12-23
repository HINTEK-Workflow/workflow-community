"use client";

import { CheckboxRow } from "@/components/ui/checkbox-row";
import { Segmented } from "@/features/workflow/work-list";
import type { MenuDevice, MenuDeviceChoices } from "@/lib/kfid/preferences";
import { isShortcuttable, MENU_ITEM_GROUPS, menuChoiceOffered, TOOLS_LABEL, type MenuAccess } from "@/lib/workflow/menu-items";
import { groupSupportViews } from "@/lib/workflow/navigation";

/**
 * Which menu buttons are shown (2026-09-30): each person chooses; display only, never access. Since 2026-10-21
 * (UX-granskningen C1) chosen in the menu itself – Anpassa menyn at its foot – instead of under Mina inställningar.
 * A page under Mer can also be a shortcut directly in the menu. Only the buttons the person may use are offered.
 * Per device since 2026-10-24: one choice for Mer on the phone, one for the computer's and the tablet's menu. Since 2026-11-02
 * that menu has no Användare or Operatörskonton, and its choice Workflow AI decides the floating icon; Mer's rows are as before.
 */
export function MenuVisibilityChoices({ access, device, onDevice, hiddenMenuItems: hidden, menuShortcuts: shortcuts, onChange }: {
  access: MenuAccess | null;
  device: MenuDevice;
  onDevice: (device: MenuDevice) => void;
  hiddenMenuItems: readonly string[];
  menuShortcuts: readonly string[];
  onChange: (choices: MenuDeviceChoices) => void;
}) {
  const groups = MENU_ITEM_GROUPS.map((group) => ({ ...group, items: group.items.filter((item) => menuChoiceOffered(item.key, device, access)) })).filter((group) => group.items.length)
    // Mer's pages under the same headings as in the menu itself (2026-12-21).
    .flatMap((group) => group.title !== TOOLS_LABEL ? [group] : groupSupportViews(group.items.map((item) => item.key))
      .map((part) => ({ title: `${TOOLS_LABEL} › ${part.title}`, items: group.items.filter((item) => (part.views as readonly string[]).includes(item.key)) })));
  // No frame or heading of its own (2026-10-22): the popup's title Anpassa menyn says it.
  return <div className="space-y-3" data-testid="menu-visibility">
    <Segmented label="Enhet" value={device} onChange={onDevice} testId="menu-visibility-device"
      options={[{ value: "phone", label: "Telefon" }, { value: "desktop", label: "Dator och surfplatta" }]} />
    <p className="text-xs text-muted-foreground">Bocka ur det du inte använder. Det du döljer finns kvar och kan väljas igen. Översikt och Inställningar visas alltid.</p>
    {/* Two columns, a long choice wrapping (2026-10-22: one column was tried and two looked better). */}
    <div className="grid gap-4 sm:grid-cols-2">
      {groups.map((group) => <div key={group.title} className="space-y-2">
        <p className="text-xs font-medium text-muted-foreground">{group.title}</p>
        {group.items.map((item) => {
          const visible = !hidden.includes(item.key);
          const supportKey = isShortcuttable(item.key) ? item.key : null;
          const shortcut = Boolean(supportKey && shortcuts.includes(supportKey));
          return <div key={item.key} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <CheckboxRow className="min-h-11" checked={visible} onCheckedChange={(value) => onChange({
                hiddenMenuItems: value === true ? hidden.filter((key) => key !== item.key) : [...hidden, item.key],
                menuShortcuts: value === true ? [...shortcuts] : shortcuts.filter((key) => key !== item.key),
              })} label={item.label}
                  /* The button's name, and in smaller text what follows it or where it sits (2026-10-22). */
                  descriptionClassName="text-xs" description={item.key === "ai" && device === "desktop" ? "Ikonen vid pilarna" : "detail" in item ? item.detail : undefined} />
            {supportKey ? <CheckboxRow rowTestId={`menu-shortcut-choice-${item.key}`} textSize="xs" className="min-h-11 text-muted-foreground" checked={shortcut} disabled={!visible} aria-label={`Visa ${item.label} som genväg i menyn`} onCheckedChange={(value) => onChange({
                hiddenMenuItems: [...hidden],
                menuShortcuts: value === true ? [...shortcuts.filter((key) => key !== supportKey), supportKey] : shortcuts.filter((key) => key !== supportKey),
              })} label="Genväg" /> : null}
          </div>;
        })}
      </div>)}
    </div>
  </div>;
}
