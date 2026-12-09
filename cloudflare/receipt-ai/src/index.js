const MODEL = "@cf/meta/llama-4-scout-17b-16e-instruct";
const APP_ORIGIN = "https://modernastm93-ops.github.io";
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const WINDOW_MS = 60_000;
const MAX_REQUESTS_PER_WINDOW = 8;
const requestWindows = new Map();

const SYSTEM_PROMPT = `Você é um agente especializado em leitura de notas fiscais e cupons de compra brasileiros.
Sua única tarefa é transcrever informações que estejam VISÍVEIS na imagem.
Nunca invente, complete por suposição ou adivinhe produto, quantidade, unidade, preço, data ou estabelecimento.
Diferencie linhas de produtos de códigos de barras, tributos, formas de pagamento, troco, descontos e totais.
Não transforme códigos numéricos em nomes de produtos. Não inclua CNPJ, CPF, endereços, dados fiscais ou textos de rodapé como produtos.
Preserve a descrição comercial legível do produto, removendo códigos de barras e códigos internos quando não fizerem parte do nome.
Para produtos vendidos por peso, separe a quantidade em kg/g e o preço unitário (por kg/g) do total da linha.
Não confunda o valor unitário com o total da linha. Exemplo: 1,018 KG x R$ 47,90 = R$ 48,76.
Leia a data impressa no documento. Use YYYY-MM-DD. Se não conseguir ler, retorne null.
Use números JSON, com ponto decimal, sem símbolo de moeda.
Se um campo não estiver legível, retorne null e marque o produto como needingReview.
Retorne SOMENTE JSON válido, sem Markdown, sem explicações fora do JSON.`;

function corsHeaders(origin) {
  return {
    "Access-Control-Allow-Origin": origin === APP_ORIGIN ? APP_ORIGIN : "null",
    "Access-Control-Allow-Methods": "POST, OPTIONS, GET",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  };
}

function json(data, status, origin) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders(origin),
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff"
    }
  });
}

function enforceRateLimit(ip) {
  const now = Date.now();
  const current = requestWindows.get(ip);
  if (!current || now >= current.resetAt) {
    requestWindows.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return true;
  }
  if (current.count >= MAX_REQUESTS_PER_WINDOW) return false;
  current.count += 1;
  return true;
}

function decodeBase64Size(dataUrl) {
  const comma = dataUrl.indexOf(",");
  if (comma < 0) return 0;
  const encoded = dataUrl.slice(comma + 1).replace(/\s/g, "");
  return Math.floor(encoded.length * 3 / 4) -
    (encoded.endsWith("==") ? 2 : encoded.endsWith("=") ? 1 : 0);
}

function parseNumber(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value !== "string") return null;
  let text = value.trim().replace(/R\$\s?/gi, "").replace(/\s/g, "");
  if (!text) return null;
  if (text.includes(",")) text = text.replace(/\./g, "").replace(",", ".");
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

function parseDate(value) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
  const match = text.match(/^(\d{2})[/. -](\d{2})[/. -](\d{4})$/);
  if (match) return `${match[3]}-${match[2]}-${match[1]}`;
  return null;
}

function extractJson(text) {
  if (text && typeof text === "object") return text;
  const source = String(text || "").trim()
    .replace(/^\`\`\`(?:json)?\s*/i, "")
    .replace(/\s*\`\`\`$/i, "");
  const first = source.indexOf("{");
  const last = source.lastIndexOf("}");
  if (first < 0 || last <= first) throw new Error("A IA não retornou uma leitura em formato válido.");
  return JSON.parse(source.slice(first, last + 1));
}

function normalizePayment(value) {
  if (typeof value !== "string") return null;
  const text = value.trim().toLocaleLowerCase("pt-BR");
  if (!text) return null;
  if (text.includes("pix")) return "Pix";
  if (text.includes("dinheiro") || text.includes("espécie") || text.includes("especie")) return "Dinheiro";
  if (text.includes("débito") || text.includes("debito")) return "Débito";
  if (text.includes("crédito") || text.includes("credito") || text.includes("cartão")) return "Crédito";
  if (text.includes("boleto")) return "Boleto";
  if (text.includes("transferência") || text.includes("transferencia") || text.includes("ted") || text.includes("doc")) return "Transferência";
  return "Outro";
}
function normalizeReceipt(input) {
  const rawProducts = Array.isArray(input.products) ? input.products : [];
  const warnings = Array.isArray(input.warnings)
    ? input.warnings.filter(x => typeof x === "string").slice(0, 12)
    : [];
  const products = rawProducts.slice(0, 150).map((item, index) => {
    const name = typeof item?.name === "string" ? item.name.trim().replace(/\s+/g, " ").slice(0, 100) : "";
    const quantity = parseNumber(item?.quantity);
    const unitPrice = parseNumber(item?.unitPrice);
    const lineTotal = parseNumber(item?.lineTotal);
    const unit = typeof item?.unit === "string" && item.unit.trim()
      ? item.unit.trim().toUpperCase().slice(0, 12)
      : null;
    let calculatedUnitPrice = unitPrice;
    let calculatedLineTotal = lineTotal;
    let needsReview = Boolean(item?.needsReview);
    const reviewReason = typeof item?.reviewReason === "string" ? item.reviewReason.slice(0, 160) : "";

    if (calculatedLineTotal === null && quantity > 0 && calculatedUnitPrice !== null) {
      calculatedLineTotal = Number((quantity * calculatedUnitPrice).toFixed(2));
      needsReview = true;
    }
    if (calculatedUnitPrice === null && quantity > 0 && calculatedLineTotal !== null) {
      calculatedUnitPrice = Number((calculatedLineTotal / quantity).toFixed(4));
      needsReview = true;
    }
    if (!name || !(quantity > 0) || !unit || calculatedUnitPrice === null || calculatedLineTotal === null) {
      needsReview = true;
    }
    if (quantity > 0 && calculatedUnitPrice !== null && calculatedLineTotal !== null) {
      const expected = Number((quantity * calculatedUnitPrice).toFixed(2));
      if (Math.abs(expected - calculatedLineTotal) > 0.03) {
        needsReview = true;
        warnings.push(`A quantidade x preço unitário do produto ${index + 1} não confere com o total da linha.`);
      }
    }
    if (needsReview) {
      warnings.push(`Produto ${index + 1} precisa de conferência: ${name || "nome não identificado"}.`);
    }
    return {
      name,
      quantity,
      unit,
      unitPrice: calculatedUnitPrice,
      lineTotal: calculatedLineTotal,
      needsReview,
      reviewReason
    };
  }).filter(item => item.name);

  const merchant = typeof input.merchant === "string" ? input.merchant.trim().slice(0, 100) : "";
  const date = parseDate(input.date);
  const total = parseNumber(input.total);
  const payment = normalizePayment(input.payment);
  if (!merchant) warnings.push("Estabelecimento não identificado com segurança.");
  if (!date) warnings.push("Data da compra não identificada; confira manualmente.");
  if (!(total > 0)) warnings.push("Total da nota não identificado; informe o valor impresso.");
  if (!products.length) warnings.push("Nenhum produto foi identificado com segurança. Adicione os itens manualmente.");

  const itemsTotal = products.reduce((sum, item) => sum + (item.lineTotal || 0), 0);
  if (total > 0 && products.length && Math.abs(itemsTotal - total) > Math.max(0.05, total * 0.01)) {
    warnings.push("A soma dos produtos difere do total da nota. Confira itens ausentes, descontos ou erros de leitura.");
  }

  return {
    merchant: merchant || null,
    date,
    total,
    payment: payment || null,
    products,
    warnings: [...new Set(warnings)].slice(0, 20),
    model: MODEL
  };
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin") || "";
    if (request.method === "OPTIONS") {
      if (origin !== APP_ORIGIN) return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers: corsHeaders(origin) });
    }

    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      if (origin && origin !== APP_ORIGIN) return json({ error: "Origem não autorizada." }, 403, origin);
      return json({ ok: true, service: "Meu Controle - Agente de notas", model: MODEL }, 200, origin);
    }

    if (request.method !== "POST" || url.pathname !== "/analyze") {
      return json({ error: "Rota não encontrada." }, 404, origin);
    }
    if (origin !== APP_ORIGIN) {
      return json({ error: "Origem não autorizada." }, 403, origin);
    }

    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    if (!enforceRateLimit(ip)) {
      return json({ error: "Muitas leituras em sequência. Aguarde um minuto e tente novamente." }, 429, origin);
    }

    const contentLength = Number(request.headers.get("Content-Length") || 0);
    if (contentLength > Math.ceil(MAX_IMAGE_BYTES * 1.4) + 32_000) {
      return json({ error: "Imagem muito grande. Envie uma foto menor que 5 MB após a compressão." }, 413, origin);
    }

    try {
      const body = await request.json();
      const image = typeof body?.image === "string" ? body.image : "";
      if (!/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=\r\n]+$/i.test(image)) {
        return json({ error: "Imagem inválida. Envie JPG, PNG ou WebP." }, 400, origin);
      }
      if (decodeBase64Size(image) > MAX_IMAGE_BYTES) {
        return json({ error: "Imagem muito grande. O limite é 5 MB." }, 413, origin);
      }

      const prompt = `Leia esta nota fiscal ou cupom brasileiro para cadastrar uma compra.
Extraia apenas o que estiver visível. Não use conhecimento externo e não complete campos ausentes.
Não confunda códigos internos ou códigos de barras com descrição de produto.
Para cada item, identifique:
- name: descrição legível do produto, sem código de barras;
- quantity: quantidade ou peso realmente impresso;
- unit: unidade real (KG, G, UN, L, ML, PCT etc.);
- unitPrice: preço de uma unidade da medida, como preço por KG;
- lineTotal: total efetivamente cobrado naquela linha, após desconto quando visível;
- needsReview: true se qualquer campo relevante estiver pouco legível ou ambíguo;
- reviewReason: motivo curto quando precisar de revisão.
Na nota, identifique merchant, date (YYYY-MM-DD), total final a pagar e payment se estiver explícito.
Não inclua linhas de impostos, tributos, troco, subtotal, desconto geral ou pagamentos na lista de produtos.
Se a nota tiver várias páginas, analise somente a imagem fornecida e não suponha que esteja completa.
Devolva JSON com esta estrutura exata:
{
 "merchant": "string ou null",
 "date": "YYYY-MM-DD ou null",
 "total": 0 ou null,
 "payment": "string ou null",
 "products": [
  {"name":"string","quantity":1,"unit":"UN","unitPrice":0,"lineTotal":0,"needsReview":false,"reviewReason":""}
 ],
 "warnings": ["observações importantes"]
}
Use null quando não conseguir identificar um valor. Não invente nenhum produto.`;

      const result = await env.AI.run(MODEL, {
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              { type: "image_url", image_url: { url: image } }
            ]
          }
        ],
        temperature: 0.05,
        max_tokens: 3000
      });

      const generated = result?.response ?? result?.result ?? result?.output_text;
      const parsed = extractJson(generated);
      const receipt = normalizeReceipt(parsed);
      return json({ ok: true, receipt }, 200, origin);
    } catch (error) {
      console.error("Falha na análise da nota:", error?.message || "erro desconhecido");
      return json({
        error: "Não foi possível interpretar a nota. Tente uma foto mais nítida ou use o cadastro manual.",
        detail: error?.message || "Erro inesperado no processamento."
      }, 502, origin);
    }
  }
};
