import * as React from 'react';
import * as DropdownMenuPrimitive from '@radix-ui/react-dropdown-menu';
import { Check, ChevronsUpDown } from 'lucide-react';
import { cn } from '@/src/lib/utils';

interface SelectContextValue {
  value: string;
  disabled: boolean;
  onValueChange?: (value: string) => void;
  labels: Map<string, React.ReactNode>;
}

const SelectContext = React.createContext<SelectContextValue>({
  value: '',
  disabled: false,
  labels: new Map(),
});

function collectItemLabels(
  children: React.ReactNode,
  map: Map<string, React.ReactNode>
) {
  React.Children.forEach(children, (child) => {
    if (!React.isValidElement(child)) return;
    const props = child.props as {
      value?: unknown;
      children?: React.ReactNode;
    };
    if (typeof props.value === 'string' && child.type === SelectItem) {
      map.set(props.value, props.children);
    } else if (props.children) {
      collectItemLabels(props.children, map);
    }
  });
}

interface SelectProps {
  value?: string;
  defaultValue?: string;
  onValueChange?: (value: string) => void;
  disabled?: boolean;
  children: React.ReactNode;
}

export function Select({
  value: controlledValue,
  defaultValue = '',
  onValueChange,
  disabled = false,
  children,
}: SelectProps) {
  const [uncontrolledValue, setUncontrolledValue] = React.useState(defaultValue);
  const isControlled = controlledValue !== undefined;
  const currentValue = isControlled ? controlledValue : uncontrolledValue;

  const handleChange = React.useCallback(
    (next: string) => {
      if (!isControlled) setUncontrolledValue(next);
      onValueChange?.(next);
    },
    [isControlled, onValueChange]
  );

  const labels = React.useMemo(() => {
    const map = new Map<string, React.ReactNode>();
    collectItemLabels(children, map);
    return map;
  }, [children]);

  return (
    <SelectContext.Provider
      value={{ value: currentValue, onValueChange: handleChange, labels, disabled }}
    >
      <DropdownMenuPrimitive.Root modal={false}>
        {children}
      </DropdownMenuPrimitive.Root>
    </SelectContext.Provider>
  );
}

export const SelectGroup = DropdownMenuPrimitive.Group;

export function SelectValue({ placeholder }: { placeholder?: string }) {
  const { value, labels } = React.useContext(SelectContext);
  const label = labels.get(value);
  return <>{label ?? placeholder ?? value}</>;
}

export const SelectTrigger = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Trigger>
>(({ className, children, disabled, ...props }, ref) => (
  <DropdownMenuPrimitive.Trigger
    ref={ref}
    role="combobox"
    disabled={React.useContext(SelectContext).disabled || disabled}
    className={cn(
      'group inline-flex h-8 w-full items-center justify-between gap-2 rounded-full border border-[var(--border-hairline)] bg-[var(--bg-subtle)]/72 px-3 text-[12.5px] font-medium text-[var(--text-primary)] shadow-[inset_0_0.5px_0_rgba(255,255,255,0.45)] dark:shadow-[inset_0_0.5px_0_rgba(255,255,255,0.06)] transition-[background-color,border-color,color] duration-150 hover:bg-[var(--bg-subtle)] hover:border-[var(--border-strong)] data-[state=open]:border-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap cursor-pointer',
      className
    )}
    {...props}
  >
    <span className="truncate">{children}</span>
    <ChevronsUpDown
      className="h-3.5 w-3.5 shrink-0 text-[var(--text-tertiary)] group-hover:text-[var(--text-secondary)] transition-colors"
      strokeWidth={1.9}
    />
  </DropdownMenuPrimitive.Trigger>
));
SelectTrigger.displayName = 'SelectTrigger';

export const SelectContent = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.Content>
>(({ className, children, sideOffset = 6, align = 'start', ...props }, ref) => {
  const { value, onValueChange } = React.useContext(SelectContext);
  return (
    <DropdownMenuPrimitive.Portal>
      <DropdownMenuPrimitive.Content
        ref={ref}
        align={align}
        sideOffset={sideOffset}
        className={cn(
          'apple-popover replay-glass-popover data-[state=closed]:animate-none! z-50 min-w-[var(--radix-dropdown-menu-trigger-width)] overflow-hidden rounded-[14px] p-1 text-[var(--text-primary)]',
          className
        )}
        {...props}
      >
        <div className="replay-popover-scroll max-h-[304px] overflow-y-auto overscroll-contain">
          <DropdownMenuPrimitive.RadioGroup
            value={value}
            onValueChange={onValueChange}
          >
            {children}
          </DropdownMenuPrimitive.RadioGroup>
        </div>
      </DropdownMenuPrimitive.Content>
    </DropdownMenuPrimitive.Portal>
  );
});
SelectContent.displayName = 'SelectContent';

export const SelectItem = React.forwardRef<
  React.ElementRef<typeof DropdownMenuPrimitive.RadioItem>,
  React.ComponentPropsWithoutRef<typeof DropdownMenuPrimitive.RadioItem>
>(({ className, children, ...props }, ref) => (
  <DropdownMenuPrimitive.RadioItem
    ref={ref}
    className={cn(
      'relative flex w-full cursor-pointer select-none items-center rounded-[9px] py-[6px] pl-7 pr-3 text-[13px] font-normal text-[var(--text-primary)] outline-none transition-none data-[highlighted]:bg-[var(--accent-solid)] data-[highlighted]:text-white data-[highlighted]:active:bg-[var(--accent-solid-hover)] data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
      className
    )}
    {...props}
  >
    <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
      <DropdownMenuPrimitive.ItemIndicator>
        <Check className="h-3.5 w-3.5" strokeWidth={2.3} />
      </DropdownMenuPrimitive.ItemIndicator>
    </span>
    <span className="truncate">{children}</span>
  </DropdownMenuPrimitive.RadioItem>
));
SelectItem.displayName = 'SelectItem';
