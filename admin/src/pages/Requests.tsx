import { useEffect, useState } from "react";
import Sidebar from "../components/Sidebar";
import { MainContent, PageTitle } from "../components/ui/StyledComponents";
import api from "../services/api";

type Status = "pending" | "closed";
type RequestRow = { id: number; email: string | null; created_at: string; closed_at: string | null };
type Result = { data: RequestRow[]; meta: { lastPage: number } };

const action = "rounded-lg border border-purple-200 bg-white/75 px-3 py-2 font-medium text-purple-800 disabled:opacity-50";
const formatDate = (date: string | null) => date ? new Date(date).toLocaleString("pt-BR") : "—";

export default function Requests() {
  const [status, setStatus] = useState<Status>("pending");
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState("");
  const [closing, setClosing] = useState<number | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api.get<Result>("/admin/requests", { params: { status, page }, signal: controller.signal })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (page > Math.max(1, data.meta.lastPage)) setPage(Math.max(1, data.meta.lastPage));
        else setResult(data);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("Não foi possível carregar as solicitações.");
      });
    return () => controller.abort();
  }, [status, page, revision]);

  function clearList() {
    setResult(null);
    setError("");
  }

  async function closeRequest(id: number) {
    if (!window.confirm("Encerrar esta solicitação? O e-mail será removido da fila. Esta ação não exclui a conta.")) return;
    setClosing(id);
    setError("");
    try {
      await api.patch(`/admin/requests/${id}/close`);
      setResult(null);
      setRevision((value) => value + 1);
    } catch {
      setError("Não foi possível encerrar a solicitação. Atualize a lista e tente novamente.");
    } finally {
      setClosing(null);
    }
  }

  return (
    <>
      <Sidebar />
      <MainContent>
        <PageTitle>Solicitações</PageTitle>
        <p className="max-w-3xl text-[#665476]">Pedidos de exclusão de conta enviados pelo formulário público. Confirme a titularidade antes de tratar o pedido. Encerre a solicitação depois de concluir o atendimento.</p>
        <div className="my-4 flex flex-wrap items-end gap-3">
          <label className="grid gap-1 text-sm font-medium text-[#665476]">
            Situação
            <select className={action} value={status} disabled={closing !== null} onChange={(event) => {
              clearList();
              setStatus(event.target.value === "closed" ? "closed" : "pending");
              setPage(1);
            }}>
              <option value="pending">Pendentes</option>
              <option value="closed">Encerradas</option>
            </select>
          </label>
          <button type="button" className={action} disabled={closing !== null} onClick={() => { clearList(); setRevision((value) => value + 1); }}>Atualizar</button>
        </div>
        {error && <p role="alert" className="text-red-800">{error}</p>}
        {!result && !error && <p role="status">Carregando solicitações…</p>}
        {result && !result.data.length && <p>Nenhuma solicitação nesta situação.</p>}
        {result && result.data.length > 0 && (
          <div className="max-h-[65vh] overflow-auto rounded-2xl border border-white/70 bg-white/60">
            <table className="w-full text-left text-sm text-[#4b365a]">
              <thead className="sticky top-0 bg-[#faf4ff]">
                <tr><th scope="col" className="p-3">Pedido</th><th scope="col" className="p-3">E-mail da conta</th><th scope="col" className="p-3">Recebido em</th><th scope="col" className="p-3">{status === "pending" ? "Ação" : "Encerrado em"}</th></tr>
              </thead>
              <tbody>
                {result.data.map((row) => (
                  <tr key={row.id} className="border-t border-white/80">
                    <td className="p-3">#{row.id} · Exclusão de conta</td>
                    <td className="break-all p-3">{row.email ?? "Removido"}</td>
                    <td className="p-3">{formatDate(row.created_at)}</td>
                    <td className="p-3">{status === "pending" ? (
                      <button type="button" className={action} disabled={closing !== null} onClick={() => void closeRequest(row.id)}>{closing === row.id ? "Encerrando…" : "Encerrar"}</button>
                    ) : formatDate(row.closed_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {result && result.meta.lastPage > 1 && (
          <nav aria-label="Paginação das solicitações" className="my-4 flex items-center gap-3 text-sm">
            <button type="button" className={action} disabled={page === 1 || closing !== null} onClick={() => { clearList(); setPage(page - 1); }}>Anterior</button>
            <span>Página {page} de {result.meta.lastPage}</span>
            <button type="button" className={action} disabled={page >= result.meta.lastPage || closing !== null} onClick={() => { clearList(); setPage(page + 1); }}>Próxima</button>
          </nav>
        )}
      </MainContent>
    </>
  );
}
