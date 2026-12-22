"use client";

import {
  Children,
  Fragment,
  isValidElement,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";

type Option = {
  value: string;
  label: string;
  disabled: boolean;
  group?: string;
};
function text(node: ReactNode): string {
  return Children.toArray(node)
    .map((child) =>
      isValidElement<{ children?: ReactNode }>(child)
        ? text(child.props.children)
        : String(child),
    )
    .join("");
}
function optionsFrom(
  children: ReactNode,
  group?: string,
  disabled = false,
): Option[] {
  return Children.toArray(children).flatMap((child) => {
    if (
      !isValidElement<{
        value?: string | number;
        label?: string;
        disabled?: boolean;
        children?: ReactNode;
      }>(child)
    )
      return [];
    if (child.type === Fragment)
      return optionsFrom(child.props.children, group, disabled);
    if (child.type === "optgroup")
      return optionsFrom(
        child.props.children,
        child.props.label,
        disabled || !!child.props.disabled,
      );
    if (child.type !== "option") return [];
    const label = child.props.label ?? text(child.props.children);
    return [
      {
        value: String(child.props.value ?? label),
        label,
        disabled: disabled || !!child.props.disabled,
        group,
      },
    ];
  });
}
function valuesOf(
  value: SelectHTMLAttributes<HTMLSelectElement>["value"],
): string[] {
  return value === undefined
    ? []
    : Array.isArray(value)
      ? value.map(String)
      : [String(value)];
}

/** The hidden native control preserves FormData, validation, and existing change handlers. */
export function Select({
  children,
  value,
  defaultValue,
  onChange,
  disabled,
  multiple,
  className,
  id,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement>) {
  const generatedId = useId();
  const controlId = id ?? generatedId;
  const options = optionsFrom(children);
  const [localValue, setLocalValue] = useState(() => valuesOf(defaultValue));
  const rawValue = value === undefined ? localValue : valuesOf(value);
  const selectedValues = multiple
    ? rawValue
    : [
        options.find((o) => o.value === rawValue[0])?.value ??
          options.find((o) => !o.disabled)?.value ??
          "",
      ];
  const selected = options.filter((o) => selectedValues.includes(o.value));
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [label, setLabel] = useState<string>();
  const [position, setPosition] = useState({
    left: 0,
    top: 0,
    width: 0,
    maxHeight: 300,
    side: "bottom" as "top" | "bottom",
  });
  const trigger = useRef<HTMLButtonElement>(null);
  const native = useRef<HTMLSelectElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const search = useRef({ text: "", time: 0 });
  const defaults = JSON.stringify(valuesOf(defaultValue));

  useEffect(() => {
    const field = trigger.current?.closest("label, .field");
    if (!field) return;
    const copy = field.cloneNode(true) as HTMLElement;
    copy
      .querySelectorAll(".select-shell, input, textarea, small, button")
      .forEach((e) => e.remove());
    setLabel(copy.textContent?.trim() || undefined);
  }, []);
  useEffect(() => {
    const form = native.current?.form;
    function reset() {
      setLocalValue(JSON.parse(defaults));
      setOpen(false);
    }
    form?.addEventListener("reset", reset);
    return () => form?.removeEventListener("reset", reset);
  }, [defaults]);
  useLayoutEffect(() => {
    if (!open || disabled) return;
    function place() {
      const rect = trigger.current!.getBoundingClientRect();
      const width = Math.min(Math.max(rect.width, 180), window.innerWidth - 16);
      const menuWidth = Math.max(
        width,
        menu.current?.getBoundingClientRect().width ?? 0,
      );
      const below = window.innerHeight - rect.bottom - 12;
      const above = rect.top - 12;
      const flip =
        below < Math.min(220, options.length * 38 + 10) && above > below;
      const maxHeight = Math.min(300, flip ? above : below);
      setPosition({
        left: Math.max(8, Math.min(rect.left, window.innerWidth - menuWidth - 8)),
        top: flip ? rect.top - 6 : rect.bottom + 6,
        width,
        maxHeight,
        side: flip ? "top" : "bottom",
      });
    }
    function outside(e: PointerEvent) {
      if (
        !trigger.current?.contains(e.target as Node) &&
        !menu.current?.contains(e.target as Node)
      )
        setOpen(false);
    }
    place();
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, disabled, options.length]);
  useEffect(() => {
    if (open)
      menu.current
        ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
        ?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  function show(
    index = options.findIndex(
      (o) => !o.disabled && selectedValues.includes(o.value),
    ),
  ) {
    setActive(index >= 0 ? index : options.findIndex((o) => !o.disabled));
    setOpen(true);
  }
  function choose(index: number) {
    const option = options[index];
    if (!option || option.disabled || !native.current) return;
    const next = multiple
      ? selectedValues.includes(option.value)
        ? selectedValues.filter((v) => v !== option.value)
        : [...selectedValues, option.value]
      : [option.value];
    for (const node of native.current.options)
      node.selected = next.includes(node.value);
    native.current.dispatchEvent(new Event("change", { bubbles: true }));
    if (!multiple) setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }
  function move(direction: number) {
    let index = active;
    for (let count = 0; count < options.length; count++) {
      index = (index + direction + options.length) % options.length;
      if (!options[index].disabled) {
        setActive(index);
        break;
      }
    }
  }

  return (
    <span className="select-shell">
      <button
        ref={trigger}
        id={controlId}
        type="button"
        role="combobox"
        className={["select-control", className].filter(Boolean).join(" ")}
        disabled={disabled}
        title={props.title}
        style={props.style}
        aria-label={props["aria-label"] ?? label}
        aria-labelledby={props["aria-labelledby"]}
        aria-describedby={props["aria-describedby"]}
        aria-required={props.required}
        aria-expanded={open && !disabled}
        aria-haspopup="listbox"
        aria-controls={`${controlId}-options`}
        aria-activedescendant={
          open && active >= 0 ? `${controlId}-option-${active}` : undefined
        }
        onBlur={(e) => {
          if (!menu.current?.contains(e.relatedTarget)) setOpen(false);
        }}
        onClick={(e) => {
          e.stopPropagation();
          if (open) setOpen(false);
          else show();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !open) return;
          if (
            [
              "ArrowDown",
              "ArrowUp",
              "Home",
              "End",
              "Enter",
              " ",
              "Escape",
            ].includes(e.key)
          ) {
            e.preventDefault();
            e.stopPropagation();
            if (e.key === "Escape") setOpen(false);
            else if (e.key === "Home")
              show(options.findIndex((o) => !o.disabled));
            else if (e.key === "End")
              show(options.findLastIndex((o) => !o.disabled));
            else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              if (!open) show();
              else move(e.key === "ArrowDown" ? 1 : -1);
            } else if (open) choose(active);
            else show();
          } else if (e.key === "Tab") setOpen(false);
          else if (
            e.key.length === 1 &&
            !e.ctrlKey &&
            !e.metaKey &&
            !e.altKey
          ) {
            e.preventDefault();
            e.stopPropagation();
            const now = Date.now();
            const query =
              now - search.current.time < 700
                ? search.current.text + e.key.toLocaleLowerCase()
                : e.key.toLocaleLowerCase();
            search.current = { text: query, time: now };
            const index = options.findIndex(
              (o) =>
                !o.disabled && o.label.toLocaleLowerCase().startsWith(query),
            );
            if (index >= 0) show(index);
          }
        }}
      >
        <span className="select-value">
          {selected.map((o) => o.label).join(", ") || "Choose…"}
        </span>
        <ChevronDown size={15} aria-hidden="true" />
      </button>
      <select
        {...props}
        ref={native}
        id={`${controlId}-native`}
        className="select-native"
        tabIndex={-1}
        aria-hidden="true"
        disabled={disabled}
        multiple={multiple}
        value={multiple ? selectedValues : selectedValues[0]}
        onChange={(e) => {
          setLocalValue(Array.from(e.target.selectedOptions, (o) => o.value));
          onChange?.(e);
        }}
        onInvalid={(e) => {
          e.preventDefault();
          trigger.current?.focus();
          show();
        }}
      >
        {children}
      </select>
      {open &&
        !disabled &&
        createPortal(
          <div
            ref={menu}
            id={`${controlId}-options`}
            className="select-options"
            data-side={position.side}
            role="listbox"
            aria-label={props["aria-label"] ?? label}
            aria-multiselectable={multiple || undefined}
            style={{
              left: position.left,
              top: position.top,
              minWidth: position.width,
              maxHeight: Math.max(48, position.maxHeight),
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {options.map((option, index) => (
              <Fragment key={`${option.value}-${index}`}>
                {option.group && option.group !== options[index - 1]?.group && (
                  <div className="select-group" role="presentation">
                    {option.group}
                  </div>
                )}
                <div
                  id={`${controlId}-option-${index}`}
                  role="option"
                  aria-selected={selectedValues.includes(option.value)}
                  aria-disabled={option.disabled || undefined}
                  className="select-option"
                  data-index={index}
                  data-active={active === index || undefined}
                  onPointerMove={() => {
                    if (!option.disabled) setActive(index);
                  }}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(index)}
                >
                  <span>{option.label}</span>
                  <Check
                    size={15}
                    aria-hidden="true"
                    style={{
                      visibility: selectedValues.includes(option.value)
                        ? "visible"
                        : "hidden",
                    }}
                  />
                </div>
              </Fragment>
            ))}
            {!options.length && (
              <div className="select-group">No options available</div>
            )}
          </div>,
          document.body,
        )}
    </span>
  );
}
