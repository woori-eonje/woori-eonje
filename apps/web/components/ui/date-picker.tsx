"use client";

import * as React from "react";
import { format } from "date-fns";
import { ko } from "date-fns/locale";
import { CalendarIcon } from "lucide-react";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

interface DatePickerProps {
  label: string;
  value?: Date;
  onChange?: (date: Date | undefined) => void;
  placeholder?: string;
  disabled?: boolean;
  error?: boolean;
  fromDate?: Date;
  toDate?: Date;
}

export function DatePicker({
  label,
  value,
  onChange,
  placeholder = "날짜 선택",
  disabled,
  error,
  fromDate,
  toDate,
}: DatePickerProps) {
  const [open, setOpen] = React.useState(false);

  // 모달 내부의 달력은 브라우저의 모달 포커스 범위 안에 둔다.
  const trigger = React.useRef<HTMLButtonElement>(null);
  const [container, setContainer] = React.useState<HTMLElement>();
  const handleSelect = (date: Date | undefined) => {
    onChange?.(date);
    if (date) setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={(next) => {
      if (next) setContainer(trigger.current?.closest("dialog") ?? undefined);
      setOpen(next);
    }}>
      <PopoverTrigger asChild>
        <button
          ref={trigger}
          aria-label={`${label} ${value ? format(value, "yyyy.MM.dd (eee)", { locale: ko }) : placeholder}`}
          type="button"
          disabled={disabled}
          className={cn(
            "flex h-12 w-full items-center gap-3 rounded-[var(--radius)] border px-4",
            "text-[15px] tracking-tight font-medium text-left",
            "bg-card transition-colors",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            "disabled:cursor-not-allowed disabled:opacity-50",
            value ? "text-foreground" : "text-muted-foreground",
            error
              ? "border-destructive focus-visible:ring-destructive/30"
              : "border-input hover:border-ring/50"
          )}
        >
          <CalendarIcon className="h-4 w-4 shrink-0 text-muted-foreground" />
          <span className="flex-1">
            {value ? format(value, "yyyy.MM.dd (eee)", { locale: ko }) : placeholder}
          </span>
        </button>
      </PopoverTrigger>
      <PopoverContent container={container} className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          defaultMonth={value ?? fromDate}
          selected={value}
          onSelect={handleSelect}
          disabled={[
            ...(fromDate ? [{ before: fromDate }] : []),
            ...(toDate   ? [{ after: toDate }]   : []),
          ]}
          locale={ko}
        />
      </PopoverContent>
    </Popover>
  );
}
