"use client";

import { useState } from "react";
import {
  askUserInputSchema,
  askUserResultSchema,
  toCents,
  validateAskUserResult,
  type AskUserInput,
} from "@bo/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

export function AskUserForm({
  part,
  busy,
  readOnly,
  onAnswer,
}: {
  part: { toolCallId: string; state: string; input?: unknown };
  busy: boolean;
  readOnly: boolean;
  onAnswer: (toolCallId: string, output: { skipped: boolean; answers: { id: string; value: string | number | string[] }[] }) => Promise<void>;
}) {
  const parsed = askUserInputSchema.safeParse(part.input);
  const [values, setValues] = useState<Record<string, string | string[]>>({});
  const [problem, setProblem] = useState("");

  if (part.state === "output-available") return <p className="text-sm text-muted-foreground">Answer recorded.</p>;
  if (!parsed.success || part.state !== "input-available") return <p className="text-sm text-muted-foreground">Preparing questions…</p>;
  const formInput = parsed.data;

  function submit(skipped: boolean) {
    const result = skipped
      ? { skipped: true, answers: [] }
      : {
          skipped: false,
          answers: formInput.questions.map((question) => ({
            id: question.id,
            value: answerValue(question, values[question.id]),
          })),
        };
    const checked = askUserResultSchema.safeParse(result);
    if (!checked.success || !validateAskUserResult(formInput, checked.data).ok) {
      setProblem("Check the answers and try again.");
      return;
    }
    setProblem("");
    void onAnswer(part.toolCallId, checked.data);
  }

  return (
    <Card className="shadow-none">
      <CardHeader className="pb-2">
        <CardTitle className="text-base">A few quick answers</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {formInput.questions.map((question) => (
          <div key={question.id} className="space-y-2">
            <Label>{question.prompt}</Label>
            <QuestionControl
              question={question}
              value={values[question.id]}
              onChange={(value) => setValues((current) => ({ ...current, [question.id]: value }))}
            />
          </div>
        ))}
        {problem ? <p className="text-sm text-destructive">{problem}</p> : null}
      </CardContent>
      <CardFooter className="gap-2">
        <Button type="button" disabled={busy || readOnly} onClick={() => submit(false)}>
          Submit
        </Button>
        <Button type="button" variant="outline" disabled={busy || readOnly} onClick={() => submit(true)}>
          Skip
        </Button>
      </CardFooter>
    </Card>
  );
}

function answerValue(question: AskUserInput["questions"][number], raw: string | string[] | undefined): string | number | string[] {
  if (question.type === "multi") return Array.isArray(raw) ? raw : [];
  if (question.type === "number") return Number(raw ?? "");
  if (question.type === "currency") {
    const text = typeof raw === "string" ? raw : "";
    if (text.trim() === "0" || text.trim() === "0.00") return 0;
    return toCents(text) ?? Number.NaN;
  }
  return typeof raw === "string" ? raw : "";
}

function QuestionControl({
  question,
  value,
  onChange,
}: {
  question: AskUserInput["questions"][number];
  value: string | string[] | undefined;
  onChange: (value: string | string[]) => void;
}) {
  if (question.type === "single") {
    return (
      <ToggleGroup type="single" value={typeof value === "string" ? value : ""} onValueChange={(next) => next && onChange(next)} className="flex flex-wrap justify-start gap-2">
        {(question.options ?? []).map((option) => (
          <ToggleGroupItem key={option} value={option} className="min-h-10 px-3">
            {option}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    );
  }
  if (question.type === "multi") {
    const selected = Array.isArray(value) ? value : [];
    return (
      <ToggleGroup
        type="multiple"
        value={selected}
        onValueChange={(next) => onChange(next)}
        className="flex flex-wrap justify-start gap-2"
      >
        {(question.options ?? []).map((option) => (
          <ToggleGroupItem key={option} value={option} className="min-h-10 px-3">
            {option}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    );
  }
  if (question.type === "date") {
    return <Input type="date" value={typeof value === "string" ? value : ""} onChange={(event) => onChange(event.target.value)} className="max-w-xs" />;
  }
  if (question.options && question.options.length > 0) {
    return (
      <RadioGroup value={typeof value === "string" ? value : ""} onValueChange={onChange} className="gap-2">
        {question.options.map((option) => (
          <div key={option} className="flex items-center gap-2">
            <RadioGroupItem value={option} id={`${question.id}-${option}`} />
            <Label htmlFor={`${question.id}-${option}`}>{option}</Label>
          </div>
        ))}
      </RadioGroup>
    );
  }
  return (
    <Input
      inputMode={question.type === "text" ? "text" : "decimal"}
      value={typeof value === "string" ? value : ""}
      onChange={(event) => onChange(event.target.value)}
      className="max-w-xs"
    />
  );
}