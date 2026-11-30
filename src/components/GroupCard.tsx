import { useId, type ReactNode, type Ref } from "react";
import { Icon, type IconName } from "./Icon";
import { Surface } from "./Surface";

interface HeadingProps {
  title: ReactNode;
  icon?: IconName;
  level?: "h2" | "h3";
  description?: ReactNode;
  actions?: ReactNode;
  titleRef?: Ref<HTMLHeadingElement>;
}

export function GroupHeading({ title, icon, level: Heading = "h2", description, actions, titleRef, id }: HeadingProps & { id?: string }) {
  return <header className="ccc-panel-head ccc-group-heading">
    <div className="ccc-group-copy" data-icon={icon ? true : undefined}>
      <Heading className="ccc-panel-title" id={id} ref={titleRef} tabIndex={titleRef ? -1 : undefined}>
        {icon && <Icon name={icon} />}<span>{title}</span>
      </Heading>
      {description != null && description !== false && <div className="ccc-control-caption ccc-group-description">{description}</div>}
    </div>
    {actions != null && actions !== false && <div className="ccc-module-tools">{actions}</div>}
  </header>;
}

type CardProps = HeadingProps & {
  id?: string;
  hidden?: boolean;
  "aria-busy"?: boolean;
  "aria-label"?: string;
  className?: string;
  children?: ReactNode;
};

export function GroupCard({ title, icon, level, description, actions, titleRef, children, className,
  id, hidden, "aria-label": label, "aria-busy": busy }: CardProps) {
  const headingId = useId();
  return <Surface as="section" variant="group" className={["ccc-panel", className].filter(Boolean).join(" ")}
    id={id} hidden={hidden} aria-busy={busy} aria-label={label} aria-labelledby={label ? undefined : headingId}>
    <GroupHeading title={title} icon={icon} level={level} description={description} actions={actions} titleRef={titleRef} id={headingId} />
    {children}
  </Surface>;
}

export function FieldActions({ field, children, className }: { field: ReactNode; children?: ReactNode; className?: string }) {
  return <div className={["ccc-setting-field-actions", className].filter(Boolean).join(" ")}>
    <div className="ccc-setting-field">{field}</div>
    {children != null && <div className="ccc-setting-control">{children}</div>}
  </div>;
}

export function SettingRow({ label, detail, field, children, className }: {
  label: ReactNode;
  detail?: ReactNode;
  field?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const labelId = useId();
  return <div className={["ccc-setting-row", className].filter(Boolean).join(" ")} role="group" aria-labelledby={labelId}>
    <div className="ccc-setting-copy">
      <div className="ccc-settings-label" id={labelId}>{label}</div>
      {detail != null && detail !== false && <div className="ccc-control-caption">{detail}</div>}
    </div>
    {field != null ? <FieldActions className="ccc-setting-field-line" field={field}>{children}</FieldActions>
      : children != null && <div className="ccc-setting-control">{children}</div>}
  </div>;
}
