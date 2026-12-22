"use client";

import { createSubject, updateSubject, type SubjectRow } from "@syllo/database";
import { GRADING_SYSTEMS, type GradingSystem } from "@syllo/types";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  SegmentedControl,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  useToast,
} from "@syllo/ui";
import { subjectColorFor, subjectIconFor, type SubjectColorKey } from "@syllo/design-tokens";
import { useState } from "react";
import { errorKey, useInvalidate } from "@/lib/data/queries";
import { useSupabase } from "@/lib/data/supabase-browser";
import { useT } from "@/lib/i18n/client";
import { colorKeyToHex, hexToColorKey, normalizeIconName } from "@/lib/subjects/appearance";
import { ColorPicker, IconPicker, SubjectBadgeIcon } from "./appearance-pickers";

interface SubjectFormDialogProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  subject: SubjectRow | null;
  nextSortOrder: number;
}

export function SubjectFormDialog(props: SubjectFormDialogProps) {
  const t = useT();
  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent size="lg" closeLabel={t("common.actions.close")}>
        {props.open ? <SubjectFormBody {...props} /> : null}
      </DialogContent>
    </Dialog>
  );
}

function SubjectFormBody({ onOpenChange, subject, nextSortOrder }: SubjectFormDialogProps) {
  const t = useT();
  const db = useSupabase();
  const invalidate = useInvalidate();
  const { toast } = useToast();
  const [name, setName] = useState(subject?.name ?? "");
  const [shortName, setShortName] = useState(subject?.short_name ?? "");
  const [color, setColor] = useState<SubjectColorKey>(subject ? hexToColorKey(subject.color, subject.name) : "indigo");
  const [icon, setIcon] = useState(subject ? normalizeIconName(subject.icon) : "Book");
  const [teacher, setTeacher] = useState(subject?.teacher_name ?? "");
  const [room, setRoom] = useState(subject?.room ?? "");
  const [difficulty, setDifficulty] = useState(subject?.difficulty ? String(subject.difficulty) : "0");
  const [grading, setGrading] = useState<GradingSystem>((subject?.grading_system as GradingSystem) ?? "lv_10");
  const [touchedAppearance, setTouchedAppearance] = useState(Boolean(subject));
  const [error, setError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);


  const onName = (value: string) => {
    setName(value);
    // Suggest colour + icon from the name until the student picks their own.
    if (!touchedAppearance && value.trim()) {
      setColor(subjectColorFor(value));
      setIcon(subjectIconFor(value));
    }
  };

  const save = async () => {
    const trimmed = name.trim();
    if (!trimmed) return setNameError(t("errors.invalid.required"));
    if (trimmed.length > 80) return setNameError(t("errors.invalid.tooLong", { max: 80 }));
    setSaving(true);
    setError(null);
    const payload = {
      name: trimmed,
      short_name: shortName.trim().slice(0, 12) || null,
      color: colorKeyToHex(color),
      icon,
      teacher_name: teacher.trim().slice(0, 120) || null,
      room: room.trim().slice(0, 40) || null,
      difficulty: difficulty === "0" ? null : Number(difficulty),
      grading_system: grading,
    };
    try {
      if (subject) await updateSubject(db, subject.id, payload);
      else await createSubject(db, { ...payload, sort_order: nextSortOrder });
      await invalidate("subjects", "calendar");
      toast({ title: t(subject ? "subjectsPage.toasts.updated" : "subjectsPage.toasts.created"), variant: "success" });
      onOpenChange(false);
    } catch (e) {
      setError(t(errorKey(e)));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
        <DialogHeader>
          <DialogTitle>{subject ? t("subjectsPage.edit") : t("subjectsPage.add")}</DialogTitle>
          <DialogDescription>{t("subjectsPage.formDescription")}</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="flex items-end gap-3">
            <SubjectBadgeIcon color={color} icon={icon} size="lg" />
            <Field className="flex-1" label={t("subjectsPage.fields.name")} error={nameError ?? undefined} required>
              <Input autoFocus value={name} maxLength={80} placeholder="Matemātika" onChange={(e) => onName(e.target.value)} />
            </Field>
            <Field className="w-28" label={t("subjectsPage.fields.shortName")}>
              <Input value={shortName} maxLength={12} placeholder="MAT" onChange={(e) => setShortName(e.target.value)} />
            </Field>
          </div>
          <div className="space-y-2">
            <p className="text-label">{t("onboarding.steps.subjects.colorLabel")}</p>
            <ColorPicker
              label={t("onboarding.steps.subjects.colorLabel")}
              value={color}
              onChange={(c) => {
                setColor(c);
                setTouchedAppearance(true);
              }}
            />
          </div>
          <div className="space-y-2">
            <p className="text-label">{t("onboarding.steps.subjects.iconLabel")}</p>
            <IconPicker
              label={t("onboarding.steps.subjects.iconLabel")}
              color={color}
              value={icon}
              onChange={(i) => {
                setIcon(i);
                setTouchedAppearance(true);
              }}
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("calendar.fields.teacher")} hint={t("common.states.optional")}>
              <Input value={teacher} maxLength={120} onChange={(e) => setTeacher(e.target.value)} />
            </Field>
            <Field label={t("calendar.fields.room")} hint={t("common.states.optional")}>
              <Input value={room} maxLength={40} onChange={(e) => setRoom(e.target.value)} />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <p className="text-label">{t("tasks.fields.difficulty")}</p>
              <SegmentedControl
                aria-label={t("tasks.fields.difficulty")}
                size="sm"
                fullWidth
                value={difficulty}
                onValueChange={setDifficulty}
                options={["0", "1", "2", "3", "4", "5"].map((v) => ({ value: v, label: v === "0" ? "—" : v }))}
              />
            </div>
            <Field label={t("onboarding.steps.region.gradingSystem")}>
              <Select value={grading} onValueChange={(v) => setGrading(v as GradingSystem)}>
                <SelectTrigger aria-label={t("onboarding.steps.region.gradingSystem")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {GRADING_SYSTEMS.map((g) => (
                    <SelectItem key={g} value={g}>
                      {t(`grades.systems.${g}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          {error ? (
            <p role="alert" className="text-small text-urgent-text">
              {error}
            </p>
          ) : null}
          <DialogFooter>
            <Button variant="ghost" onClick={() => onOpenChange(false)}>
              {t("common.actions.cancel")}
            </Button>
            <Button type="submit" loading={saving} loadingText={t("common.states.saving")}>
              {subject ? t("common.actions.saveChanges") : t("subjectsPage.add")}
            </Button>
          </DialogFooter>
        </form>
    </>
  );
}
