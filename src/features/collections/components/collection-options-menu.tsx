import {
  CopyIcon,
  DownloadIcon,
  EllipsisIcon,
  TextCursorIcon,
  Trash2Icon,
  UploadIcon,
} from 'lucide-react';

import { MenuActionItem } from '@/components/menu-action-item';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuGroup,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
} from '@/components/ui/dropdown-menu';
import type { SubscriptionTransferFormat } from '@/features/subscriptions/export';

interface CollectionOptionsMenuProps {
  duplicateBadge?: string;
  onRename: () => void;
  onDuplicate: () => void;
  onImport: () => void;
  onExport: (format: SubscriptionTransferFormat) => void;
  onDelete: () => void;
}

export function CollectionOptionsMenu({
  duplicateBadge,
  onRename,
  onDuplicate,
  onImport,
  onExport,
  onDelete,
}: CollectionOptionsMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            size="icon-xs"
            variant="ghost"
            aria-label="Collection options"
            className="h-4 p-3"
            onClick={(e) => e.stopPropagation()}
          />
        }
      >
        <EllipsisIcon className="size-4" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-52" align="start" side="right">
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={onRename}>
            <MenuActionItem icon={TextCursorIcon} label="Rename" />
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onDuplicate}>
            <div className="flex w-full items-center justify-between gap-2">
              <MenuActionItem icon={CopyIcon} label="Duplicate" />
              {duplicateBadge ? (
                <Badge variant="secondary" className="h-5 px-1.5 text-[11px]">
                  {duplicateBadge}
                </Badge>
              ) : null}
            </div>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={onImport}>
            <MenuActionItem icon={UploadIcon} label="Import subscriptions" />
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger onClick={(e) => e.stopPropagation()}>
              <MenuActionItem icon={DownloadIcon} label="Export" />
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              <DropdownMenuItem onClick={() => onExport('json')}>
                Export as JSON
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => onExport('csv')}>
                Export as CSV
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuItem variant="destructive" onClick={onDelete}>
            <MenuActionItem
              variant="destructive"
              icon={Trash2Icon}
              label="Delete"
            />
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
