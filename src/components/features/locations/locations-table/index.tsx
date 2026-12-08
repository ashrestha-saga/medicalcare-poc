"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import type { SiteDTO } from "@/interfaces";
import { ApiError } from "@/lib/http/apiClient";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/features/shared/shadcn/DataTable";
import { useLocationsList } from "@/components/hooks/locations/useLocationsList";
import { useLocationsColumns } from "@/components/hooks/locations/useLocationsColumns";
import { useLocationAdminForm } from "@/components/hooks/locations/useLocationAdminForm";
import { toast } from "@/store/toastStore";
import { cn } from "@/lib/utils";
import { LocationFormModal } from "../LocationFormModal";
import { DeleteLocationDialog } from "../DeleteLocationDialog";

type ListApi = ReturnType<typeof useLocationsList>;

interface LocationsTableProps {
  list: ListApi;
}

export function LocationsTable({ list }: LocationsTableProps) {
  const tFilters = useTranslations("filters");
  const form = useLocationAdminForm(() => void list.refresh());
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [keywordInput, setKeywordInput] = useState(list.q);
  const [pendingDelete, setPendingDelete] = useState<SiteDTO | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setKeywordInput(list.q);
  }, [list.q]);

  useEffect(() => {
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
  }, []);

  const setKeyword = useCallback(
    (value: string) => {
      setKeywordInput(value);
      if (searchTimer.current) clearTimeout(searchTimer.current);
      searchTimer.current = setTimeout(() => {
        list.setQ(value);
      }, 280);
    },
    [list],
  );

  const removeKeyword = useCallback(() => {
    setKeywordInput("");
    if (searchTimer.current) clearTimeout(searchTimer.current);
    list.setQ("");
  }, [list]);

  const confirmDelete = useCallback(async () => {
    if (!pendingDelete) return;
    setDeleting(true);
    try {
      await list.remove(pendingDelete.id);
      setPendingDelete(null);
    } catch (err: unknown) {
      toast.error(err instanceof ApiError ? err.message : "Delete failed.");
    } finally {
      setDeleting(false);
    }
  }, [list, pendingDelete]);

  const columns = useLocationsColumns({
    canUpdate: list.canUpdate,
    canDelete: list.canDelete,
    onEdit: form.openEdit,
    onDelete: setPendingDelete,
  });

  const trailing = useMemo(() => {
    if (!list.canCreate) return null;
    return (
      <Button type="button" size="sm" className="h-8" onClick={form.openCreate} data-testid="locations-add">
        <Plus className="h-4 w-4" />
        Create a location
      </Button>
    );
  }, [list.canCreate, form.openCreate]);

  return (
    <>
      <div className="space-y-3" data-testid="locations-list">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label={tFilters("mpsbFiltersAria")}>
          <Button
            type="button"
            size="sm"
            role="tab"
            aria-selected={list.mpsb === "all"}
            variant={list.mpsb === "all" ? "default" : "outline"}
            className={cn("h-8")}
            onClick={() => list.setMpsb("all")}
            data-testid="locations-mpsb-all"
          >
            {tFilters("mpsbAll")}
          </Button>
          <Button
            type="button"
            size="sm"
            role="tab"
            aria-selected={list.mpsb === "missing"}
            variant={list.mpsb === "missing" ? "default" : "outline"}
            className={cn("h-8")}
            onClick={() => list.setMpsb("missing")}
            data-testid="locations-mpsb-missing"
          >
            {tFilters("mpsbMissing")}
          </Button>
          <Button
            type="button"
            size="sm"
            role="tab"
            aria-selected={list.mpsb === "crucial"}
            variant={list.mpsb === "crucial" ? "default" : "outline"}
            className={cn("h-8")}
            onClick={() => list.setMpsb("crucial")}
            data-testid="locations-mpsb-crucial"
          >
            {tFilters("mpsbCrucial")}
          </Button>
          <Button
            type="button"
            size="sm"
            role="tab"
            aria-selected={list.mpsb === "appointed"}
            variant={list.mpsb === "appointed" ? "default" : "outline"}
            className={cn("h-8")}
            onClick={() => list.setMpsb("appointed")}
            data-testid="locations-mpsb-appointed"
          >
            {tFilters("mpsbAppointed")}
          </Button>
        </div>
        <DataTable
          data={list.sites}
          columns={columns}
          search
          visibility
          displayPagination
          keyword={keywordInput}
          setKeyword={setKeyword}
          removeKeyword={removeKeyword}
          isLoading={list.loading}
          totalItems={list.sites.length}
          getRowId={(row) => row.id}
          emptyMessage="No locations yet."
          searchPlaceholder={tFilters("searchLocations")}
          toolbarTrailing={trailing}
        />
      </div>

      <LocationFormModal form={form} />
      <DeleteLocationDialog
        site={pendingDelete}
        busy={deleting}
        onClose={() => setPendingDelete(null)}
        onConfirm={() => void confirmDelete()}
      />
    </>
  );
}
