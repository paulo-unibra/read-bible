import axios from "axios";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Sidebar from "../components/Sidebar";
import Toast from "../components/Toast";
import {
    Badge,
    Button,
    EmptyState,
    ErrorMessage,
    MainContent,
    PageTitle,
    Table,
    Tbody,
    Td,
    Th,
    Thead,
    Tr,
} from "../components/ui/StyledComponents";
import api from "../services/api";

type Status = "confirmed" | "pending" | "removed";
type Source = "google" | "email";
type SortKey = "createdAt" | "rewardedAt" | "referrer" | "referred" | "points";

interface Person {
  id: number;
  name: string | null;
  email: string | null;
}

interface Referral {
  id: number;
  invitedAt: string | null;
  rewardedAt: string | null;
  status: Status;
  pointsAwarded: number;
  inviteCode: string | null;
  referrer: Person;
  referred: (Person & { source: Source }) | null;
}

interface Meta {
  total: number;
  perPage: number;
  currentPage: number;
  lastPage: number;
}

interface TopReferrer {
  id: number;
  name: string | null;
  email: string | null;
  inviteCode: string | null;
  invites: number;
  confirmed: number;
  points: number;
}

interface Stats {
  total: number;
  confirmed: number;
  pending: number;
  removed: number;
  pointsAwarded: number;
  referrers: number;
  viaGoogle: number;
  viaEmail: number;
  topReferrers: TopReferrer[];
}

const STATUS_INFO: Record<Status, { label: string; badge: "success" | "warning" | "error" }> = {
  confirmed: { label: "Confirmado", badge: "success" },
  pending: { label: "Pendente", badge: "warning" },
  removed: { label: "Conta removida", badge: "error" },
};

const SOURCE_LABELS: Record<Source, string> = {
  google: "Google",
  email: "E-mail e senha",
};

const PERIODS = [
  { value: "all", label: "Todo o período" },
  { value: "today", label: "Hoje" },
  { value: "7", label: "Últimos 7 dias" },
  { value: "30", label: "Últimos 30 dias" },
  { value: "90", label: "Últimos 90 dias" },
];

const fieldClass =
  "min-h-10 w-full min-w-0 rounded border border-[var(--color-border-strong)] bg-[var(--color-bg)] px-2 py-2 text-[0.95rem] text-[var(--color-text)] focus:outline-2 focus:outline-offset-1 focus:outline-[var(--color-primary)]";
const labelClass =
  "flex min-w-0 flex-col items-stretch gap-2 text-left text-sm font-medium text-[var(--color-text-secondary)]";
const cardClass =
  "rounded-[14px] border border-[var(--color-border)] bg-[var(--color-surface)] shadow-[0_8px_24px_rgba(15,23,42,0.06)]";
const ghostButtonClass =
  "inline-flex items-center justify-center rounded-lg border border-[var(--color-border-strong)] bg-transparent px-3 py-2 text-sm font-semibold text-[var(--color-text)] transition-colors hover:bg-[var(--color-bg)] disabled:cursor-not-allowed disabled:opacity-50";

const formatNumber = (value: number) => value.toLocaleString("pt-BR");

const formatDate = (value: string | null) =>
  value
    ? new Date(value).toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "America/Sao_Paulo",
      })
    : "—";

const StatCard: React.FC<{ label: string; value: string; hint?: string }> = ({
  label,
  value,
  hint,
}) => (
  <div className={`${cardClass} px-5 py-4`}>
    <p className="m-0 text-xs font-semibold uppercase tracking-[0.04em] text-[var(--color-text-secondary)]">
      {label}
    </p>
    <p className="mb-0 mt-1.5 text-2xl font-semibold text-[var(--color-text)]">{value}</p>
    {hint && <p className="mb-0 mt-1 text-xs text-[var(--color-text-muted)]">{hint}</p>}
  </div>
);

const PersonCell: React.FC<{ person: Person | null; fallback: string; extra?: string }> = ({
  person,
  fallback,
  extra,
}) =>
  person ? (
    <>
      <div className="font-semibold">{person.name || "Sem nome"}</div>
      <div className="break-words text-xs text-[var(--color-text-secondary)]">
        {person.email || "—"}
      </div>
      {extra && <div className="mt-0.5 font-mono text-xs text-[var(--color-text-muted)]">{extra}</div>}
    </>
  ) : (
    <span className="text-[var(--color-text-muted)]">{fallback}</span>
  );

const downloadName = (header: unknown) => {
  const match = typeof header === "string" ? /filename="?([^";]+)"?/i.exec(header) : null;
  return match?.[1] ?? `convites-${new Date().toISOString().slice(0, 10)}.csv`;
};

const exportErrorMessage = async (error: unknown) => {
  const fallback = "Não foi possível exportar os convites.";
  if (!axios.isAxiosError(error) || !error.response) return fallback;
  try {
    const data: unknown = error.response.data;
    const body = JSON.parse(data instanceof Blob ? await data.text() : JSON.stringify(data));
    return typeof body?.error === "string" ? body.error : fallback;
  } catch {
    return fallback;
  }
};

const Referrals: React.FC = () => {
  const [rows, setRows] = useState<Referral[]>([]);
  const [meta, setMeta] = useState<Meta | null>(null);
  const [stats, setStats] = useState<Stats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState<{ message: string; type: "success" | "error" } | null>(null);

  const [statusFilter, setStatusFilter] = useState<"" | Status>("");
  const [sourceFilter, setSourceFilter] = useState<"" | Source>("");
  const [periodFilter, setPeriodFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [referrer, setReferrer] = useState<{ id: number; label: string } | null>(null);
  const [sort, setSort] = useState<SortKey>("createdAt");
  const [order, setOrder] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [perPage, setPerPage] = useState(50);

  const listRequest = useRef(0);
  const statsRequest = useRef(0);

  // Filtros comuns à lista, ao resumo e à exportação.
  const filterParams = useMemo(() => {
    const params: Record<string, string | number> = {};
    if (search) params.search = search;
    if (sourceFilter) params.source = sourceFilter;
    if (referrer) params.referrerId = referrer.id;
    if (dateFrom) params.from = new Date(`${dateFrom}T00:00:00`).toISOString();
    if (dateTo) params.to = new Date(`${dateTo}T23:59:59.999`).toISOString();
    if (!dateFrom && !dateTo && periodFilter !== "all") {
      const from = new Date();
      if (periodFilter === "today") from.setHours(0, 0, 0, 0);
      else from.setDate(from.getDate() - Number(periodFilter));
      params.from = from.toISOString();
    }
    return params;
  }, [search, sourceFilter, referrer, dateFrom, dateTo, periodFilter]);

  const listParams = useMemo(
    () => ({
      ...filterParams,
      ...(statusFilter ? { status: statusFilter } : {}),
      sort,
      order,
    }),
    [filterParams, statusFilter, sort, order]
  );

  const loadList = useCallback(async () => {
    const request = ++listRequest.current;
    setLoading(true);
    setError("");
    try {
      const response = await api.get("/admin/referrals", {
        params: { ...listParams, page, limit: perPage },
      });
      if (request !== listRequest.current) return;
      setRows(response.data.data);
      setMeta(response.data.meta);
    } catch (err) {
      if (request !== listRequest.current) return;
      console.error("Erro ao carregar convites:", err);
      setError("Erro ao carregar convites");
    } finally {
      if (request === listRequest.current) setLoading(false);
    }
  }, [listParams, page, perPage]);

  const loadStats = useCallback(async () => {
    const request = ++statsRequest.current;
    try {
      const response = await api.get("/admin/referrals/stats", { params: filterParams });
      if (request === statsRequest.current) setStats(response.data.data);
    } catch (err) {
      console.error("Erro ao carregar resumo de convites:", err);
    }
  }, [filterParams]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  useEffect(() => {
    loadStats();
  }, [loadStats]);

  const applyTextFilters = () => {
    setSearch(searchInput.trim());
    setPage(1);
  };

  const handleSort = (key: SortKey) => {
    if (sort === key) setOrder((current) => (current === "asc" ? "desc" : "asc"));
    else {
      setSort(key);
      setOrder(key === "referrer" || key === "referred" ? "asc" : "desc");
    }
    setPage(1);
  };

  const filterByReferrer = (person: TopReferrer) => {
    setReferrer({ id: person.id, label: person.name || person.email || `#${person.id}` });
    setPage(1);
  };

  const activeFilterCount = [
    statusFilter,
    sourceFilter,
    search,
    referrer,
    dateFrom || dateTo || periodFilter !== "all",
  ].filter(Boolean).length;

  const clearFilters = () => {
    setStatusFilter("");
    setSourceFilter("");
    setPeriodFilter("all");
    setDateFrom("");
    setDateTo("");
    setSearch("");
    setSearchInput("");
    setReferrer(null);
    setPage(1);
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const response = await api.get("/admin/referrals/export", {
        params: listParams,
        responseType: "blob",
      });
      const url = URL.createObjectURL(response.data);
      const link = document.createElement("a");
      link.href = url;
      link.download = downloadName(response.headers["content-disposition"]);
      document.body.append(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setToast({ message: "Exportação concluída.", type: "success" });
    } catch (err) {
      setToast({ message: await exportErrorMessage(err), type: "error" });
    } finally {
      setExporting(false);
    }
  };

  const sortHeader = (key: SortKey, label: string) => (
    <Th aria-sort={sort === key ? (order === "asc" ? "ascending" : "descending") : "none"}>
      <button
        type="button"
        className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-inherit uppercase tracking-[inherit] [font:inherit]"
        onClick={() => handleSort(key)}
      >
        {label}
        <span aria-hidden="true" className={sort === key ? "" : "opacity-30"}>
          {sort === key ? (order === "asc" ? "▲" : "▼") : "↕"}
        </span>
      </button>
    </Th>
  );

  return (
    <div style={{ display: "flex", minHeight: "100vh" }}>
      <Sidebar />

      <MainContent>
        <PageTitle>Convites</PageTitle>

        {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}

        {/* Resumo (respeita todos os filtros, exceto o de status) */}
        <section aria-label="Resumo dos convites" className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-3 2xl:grid-cols-6">
          <StatCard label="Convites" value={stats ? formatNumber(stats.total) : "—"} />
          <StatCard
            label="Confirmados"
            value={stats ? formatNumber(stats.confirmed) : "—"}
            hint={stats ? `${formatNumber(stats.pending)} pendentes` : undefined}
          />
          <StatCard
            label="Pontos concedidos"
            value={stats ? formatNumber(stats.pointsAwarded) : "—"}
            hint="No Tamagoshi dos convidantes"
          />
          <StatCard label="Convidantes" value={stats ? formatNumber(stats.referrers) : "—"} hint="Pessoas distintas" />
          <StatCard
            label="Via Google"
            value={stats ? formatNumber(stats.viaGoogle) : "—"}
            hint={stats ? `${formatNumber(stats.viaEmail)} por e-mail e senha` : undefined}
          />
          <StatCard
            label="Contas removidas"
            value={stats ? formatNumber(stats.removed) : "—"}
            hint="Convidado excluído antes de confirmar"
          />
        </section>

        {/* Filtros */}
        <section aria-label="Filtros" className={`${cardClass} mb-6 px-6 py-5`}>
          <div className="grid w-full grid-cols-1 items-end gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <label className={`${labelClass} xl:col-span-2`}>
              Buscar (nome, e-mail ou código):
              <input
                className={fieldClass}
                type="text"
                value={searchInput}
                placeholder="Digite e pressione Enter"
                maxLength={100}
                onChange={(event) => setSearchInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") applyTextFilters();
                }}
              />
            </label>
            <label className={labelClass}>
              Status:
              <select
                className={fieldClass}
                value={statusFilter}
                onChange={(event) => {
                  setStatusFilter(event.target.value as "" | Status);
                  setPage(1);
                }}
              >
                <option value="">Todos</option>
                {(Object.keys(STATUS_INFO) as Status[]).map((status) => (
                  <option key={status} value={status}>
                    {STATUS_INFO[status].label}
                  </option>
                ))}
              </select>
            </label>
            <label className={labelClass}>
              Origem do cadastro:
              <select
                className={fieldClass}
                value={sourceFilter}
                onChange={(event) => {
                  setSourceFilter(event.target.value as "" | Source);
                  setPage(1);
                }}
              >
                <option value="">Todas</option>
                <option value="google">{SOURCE_LABELS.google}</option>
                <option value="email">{SOURCE_LABELS.email}</option>
              </select>
            </label>
            <label className={labelClass}>
              Período:
              <select
                className={fieldClass}
                value={periodFilter}
                onChange={(event) => {
                  setPeriodFilter(event.target.value);
                  setDateFrom("");
                  setDateTo("");
                  setPage(1);
                }}
              >
                {PERIODS.map((period) => (
                  <option key={period.value} value={period.value}>
                    {period.label}
                  </option>
                ))}
              </select>
            </label>
            <label className={labelClass}>
              De:
              <input
                className={fieldClass}
                type="date"
                value={dateFrom}
                max={dateTo || undefined}
                onChange={(event) => {
                  setDateFrom(event.target.value);
                  setPeriodFilter("all");
                  setPage(1);
                }}
              />
            </label>
            <label className={labelClass}>
              Até:
              <input
                className={fieldClass}
                type="date"
                value={dateTo}
                min={dateFrom || undefined}
                onChange={(event) => {
                  setDateTo(event.target.value);
                  setPeriodFilter("all");
                  setPage(1);
                }}
              />
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <Button onClick={applyTextFilters} disabled={loading}>
                Aplicar
              </Button>
              {activeFilterCount > 0 && (
                <button type="button" className={ghostButtonClass} onClick={clearFilters}>
                  Limpar ({activeFilterCount})
                </button>
              )}
            </div>
          </div>

          {referrer && (
            <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-[var(--color-text-secondary)]">
              Convidante:
              <span className="inline-flex items-center gap-2 rounded-full bg-[var(--color-primary-light)] px-3 py-1 text-xs font-semibold text-[var(--color-primary-text)]">
                {referrer.label}
                <button
                  type="button"
                  aria-label="Remover filtro de convidante"
                  className="cursor-pointer border-0 bg-transparent p-0 text-sm leading-none text-inherit"
                  onClick={() => {
                    setReferrer(null);
                    setPage(1);
                  }}
                >
                  ×
                </button>
              </span>
            </div>
          )}

          <div className="mt-5 flex items-center justify-between gap-4 border-t border-[var(--color-border)] pt-4 max-md:flex-col max-md:items-start">
            <div className="text-sm text-[var(--color-text-secondary)]" role="status">
              {meta ? (
                <>
                  <strong>{formatNumber(meta.total)}</strong> convite(s) encontrado(s)
                </>
              ) : (
                "Carregando..."
              )}
            </div>
            <Button onClick={handleExport} disabled={exporting || loading || !meta || meta.total === 0}>
              {exporting ? "Exportando..." : "Exportar CSV"}
            </Button>
          </div>
        </section>

        {/* Ranking de convidantes */}
        {stats && stats.topReferrers.length > 0 && (
          <section aria-label="Quem mais convidou" className={`${cardClass} mb-6 overflow-x-auto px-6 py-5`}>
            <h2 className="m-0 mb-1 text-base font-semibold text-[var(--color-text)]">Quem mais convidou</h2>
            <p className="m-0 mb-3 text-sm text-[var(--color-text-secondary)]">
              Clique em uma pessoa para filtrar a lista pelos convites dela.
            </p>
            <table className="w-full border-collapse text-sm">
              <thead className="text-left text-xs uppercase text-[var(--color-text-secondary)]">
                <tr>
                  <th className="py-2 pr-4 font-semibold">#</th>
                  <th className="py-2 pr-4 font-semibold">Convidante</th>
                  <th className="py-2 pr-4 text-right font-semibold">Convites</th>
                  <th className="py-2 pr-4 text-right font-semibold">Confirmados</th>
                  <th className="py-2 text-right font-semibold">Pontos</th>
                </tr>
              </thead>
              <tbody>
                {stats.topReferrers.map((person, index) => (
                  <tr
                    key={person.id}
                    className="cursor-pointer border-t border-[var(--color-border)] hover:bg-[var(--color-surface-hover)]"
                    onClick={() => filterByReferrer(person)}
                  >
                    <td className="py-2 pr-4 text-[var(--color-text-muted)]">{index + 1}</td>
                    <td className="py-2 pr-4">
                      <button
                        type="button"
                        className="cursor-pointer border-0 bg-transparent p-0 text-left text-inherit"
                        onClick={(event) => {
                          event.stopPropagation();
                          filterByReferrer(person);
                        }}
                      >
                        <span className="block font-semibold">{person.name || "Sem nome"}</span>
                        <span className="block break-words text-xs text-[var(--color-text-secondary)]">
                          {person.email || "—"}
                        </span>
                      </button>
                    </td>
                    <td className="py-2 pr-4 text-right font-semibold">{formatNumber(person.invites)}</td>
                    <td className="py-2 pr-4 text-right">{formatNumber(person.confirmed)}</td>
                    <td className="py-2 text-right">{formatNumber(person.points)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {error && <ErrorMessage>{error}</ErrorMessage>}

        {loading && rows.length === 0 ? (
          <div style={{ textAlign: "center", padding: "2rem" }}>Carregando convites...</div>
        ) : rows.length === 0 ? (
          <EmptyState>Nenhum convite encontrado para os filtros selecionados</EmptyState>
        ) : (
          <div className={`overflow-x-auto ${loading ? "opacity-60" : ""}`} aria-busy={loading}>
            <Table>
              <Thead>
                <Tr>
                  {sortHeader("createdAt", "Convite")}
                  {sortHeader("referrer", "Convidante")}
                  {sortHeader("referred", "Convidado")}
                  <Th>Origem</Th>
                  <Th>Status</Th>
                  {sortHeader("points", "Pontos")}
                  {sortHeader("rewardedAt", "Confirmado em")}
                </Tr>
              </Thead>
              <Tbody>
                {rows.map((row) => (
                  <Tr key={row.id}>
                    <Td>{formatDate(row.invitedAt)}</Td>
                    <Td>
                      <PersonCell person={row.referrer} fallback="—" extra={row.inviteCode ?? undefined} />
                    </Td>
                    <Td>
                      <PersonCell person={row.referred} fallback="Conta removida" />
                    </Td>
                    <Td>
                      {row.referred ? (
                        <Badge className="whitespace-nowrap" type={row.referred.source === "google" ? "info" : undefined}>
                          {SOURCE_LABELS[row.referred.source]}
                        </Badge>
                      ) : (
                        "—"
                      )}
                    </Td>
                    <Td>
                      <Badge className="whitespace-nowrap" type={STATUS_INFO[row.status].badge}>{STATUS_INFO[row.status].label}</Badge>
                    </Td>
                    <Td>{row.status === "confirmed" ? formatNumber(row.pointsAwarded) : "—"}</Td>
                    <Td>{formatDate(row.rewardedAt)}</Td>
                  </Tr>
                ))}
              </Tbody>
            </Table>
          </div>
        )}

        {meta && (
          <div className="mt-6 flex flex-wrap items-center justify-between gap-4 text-sm text-[var(--color-text-secondary)]">
            <label className="flex items-center gap-2 text-xs font-medium">
              Itens por página
              <select
                aria-label="Itens por página"
                value={perPage}
                onChange={(event) => {
                  setPerPage(Number(event.target.value));
                  setPage(1);
                }}
                className="rounded-lg border border-[var(--color-border-strong)] bg-white/80 px-3 py-2 text-xs"
              >
                {[20, 50, 100].map((count) => (
                  <option key={count} value={count}>
                    {count}
                  </option>
                ))}
              </select>
            </label>
            {meta.lastPage > 1 && (
              <div className="flex items-center gap-3">
                <Button onClick={() => setPage(page - 1)} disabled={page <= 1 || loading}>
                  ← Anterior
                </Button>
                <span>
                  Página {meta.currentPage} de {meta.lastPage}
                </span>
                <Button onClick={() => setPage(page + 1)} disabled={page >= meta.lastPage || loading}>
                  Próxima →
                </Button>
              </div>
            )}
          </div>
        )}
      </MainContent>
    </div>
  );
};

export default Referrals;
