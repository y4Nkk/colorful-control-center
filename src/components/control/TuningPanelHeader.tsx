import type { ReactNode } from "react";
import { DetailsDialog } from "../DetailsDialog";
import type { IconName } from "../Icon";
import { GroupHeading } from "../GroupCard";

export function TuningPanelHeader({ title, icon, hardwareName, detailsTitle, children }: {
  title: string; icon: IconName; hardwareName: string | null; detailsTitle: string; children: ReactNode;
}) {
  return <GroupHeading title={title} icon={icon} description={hardwareName?.trim() || "型号未读取"}
    actions={<DetailsDialog title={detailsTitle}>{children}</DetailsDialog>} />;
}
