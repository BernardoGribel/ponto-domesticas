// Ponto das domésticas · aviso de atraso pelo servidor
// Roda a cada minuto (agendado no banco). Para cada funcionária com escala hoje que ainda não
// registrou a entrada: quando o atraso chega ao "aviso_min" (padrão 10 min), envia uma notificação
// dizendo quantos minutos restam até a tolerância "tol_entrada" (padrão 15 min). Um aviso por dia.
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

// chave de servidor: aceita o formato novo (SUPABASE_SECRET_KEYS) e o legado (SUPABASE_SERVICE_ROLE_KEY)
function chaveServidor(): string {
  const novas = Deno.env.get("SUPABASE_SECRET_KEYS");
  if (novas) { try { const v = Object.values(JSON.parse(novas))[0]; if (v) return String(v); } catch { /* segue */ } }
  return Deno.env.get("SUPABASE_SECRET_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
}
const sb = createClient(Deno.env.get("SUPABASE_URL")!, chaveServidor());
webpush.setVapidDetails(
  Deno.env.get("VAPID_SUBJECT") || "mailto:ponto@ponto.example.com",
  Deno.env.get("VAPID_PUBLIC")!,
  Deno.env.get("VAPID_PRIVATE")!,
);

const DOW: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const toMin = (t: string) => { const [h, m] = String(t).split(":").map(Number); return h * 60 + (m || 0); };
const addDays = (key: string, n: number) => { const d = new Date(key + "T12:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

function agoraSP() {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23", weekday: "short",
  }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return { hoje: `${p.year}-${p.month}-${p.day}`, min: +p.hour * 60 + +p.minute, dow: DOW[p.weekday] };
}

Deno.serve(async (req) => {
  if (req.headers.get("x-cron-secret") !== Deno.env.get("CRON_SECRET")) return new Response("proibido", { status: 403 });
  const { hoje, min, dow } = agoraSP();

  const { data: cfg } = await sb.from("config").select("*").eq("id", 1).single();
  const aviso = cfg?.aviso_min ?? 10, tol = cfg?.tol_entrada ?? 15;
  if ((cfg?.feriados || []).some((f: { d: string }) => f.d === hoje)) return Response.json({ ok: true, motivo: "feriado" });

  const { data: perfis } = await sb.from("perfis").select("id,nome,escala,ferias").eq("papel", "funcionaria").eq("ativo", true);
  const { data: bat } = await sb.from("batidas").select("user_id").gte("criado_em", `${hoje}T00:00:00-03:00`);
  const { data: env } = await sb.from("avisos_enviados").select("user_id").eq("data", hoje).eq("tipo", "entrada");
  const { data: aprov } = await sb.from("solicitacoes_horas").select("user_id").eq("data", hoje).eq("status", "aprovada");
  const bateu = new Set((bat || []).map((b) => b.user_id));
  const avisada = new Set((env || []).map((a) => a.user_id));
  const comPedido = new Set((aprov || []).map((a) => a.user_id));

  const enviados: string[] = [];
  for (const p of perfis || []) {
    const sc = (p.escala || {})[String(dow)];
    if (!sc || bateu.has(p.id) || avisada.has(p.id) || comPedido.has(p.id)) continue;
    const ferias = (p.ferias || []).some((f: { ini?: string; dias?: number }) => f.ini && hoje >= f.ini && hoje < addDays(f.ini, +(f.dias || 0)));
    if (ferias) continue;
    const atraso = min - toMin(sc.e);
    if (atraso < aviso || atraso >= tol) continue;

    const resta = tol - atraso, lim = toMin(sc.e) + tol;
    const limTxt = `${String(Math.floor(lim / 60)).padStart(2, "0")}:${String(lim % 60).padStart(2, "0")}`;
    const msg = JSON.stringify({
      title: "Ponto: registre sua entrada",
      body: `${p.nome}, sua escala começou às ${sc.e}. Você tem ${resta} min, até ${limTxt}, para entrar sem precisar justificar.`,
      tag: `atraso-${hoje}`,
    });
    // registra antes de enviar, para nunca mandar duas vezes no mesmo dia
    const { error } = await sb.from("avisos_enviados").insert({ user_id: p.id, data: hoje, tipo: "entrada" });
    if (error) continue;
    const { data: subs } = await sb.from("push_subs").select("*").eq("user_id", p.id);
    for (const s of subs || []) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, msg, { TTL: 600, urgency: "high" });
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await sb.from("push_subs").delete().eq("id", s.id); // celular desinstalou ou revogou
      }
    }
    enviados.push(p.nome);
  }
  return Response.json({ ok: true, hoje, enviados });
});
