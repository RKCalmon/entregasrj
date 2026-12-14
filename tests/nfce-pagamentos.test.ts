import { expect, test } from "bun:test";
import { formasPagamentoNfce, valorTrocoNfce } from "../src/lib/nfce-pagamentos";

test("NFC-e: venda de uma forma só manda um detPag com o total da nota", () => {
  expect(formasPagamentoNfce("pix", 42.5, [{ forma: "pix", valor: 42.5, estornado_em: null }]))
    .toEqual([{ forma_pagamento: "17", valor_pagamento: 42.5 }]);
  expect(formasPagamentoNfce("dinheiro", 10, [])).toEqual([{ forma_pagamento: "01", valor_pagamento: 10 }]);
});

test("NFC-e: forma desconhecida numa venda de uma forma só continua 99", () => {
  expect(formasPagamentoNfce("cheque", 10, [])).toEqual([{ forma_pagamento: "99", valor_pagamento: 10 }]);
});

test("NFC-e: venda dividida manda um detPag por parte não estornada, com o código de cada forma", () => {
  const partes = [
    { forma: "dinheiro", valor: 23.83, estornado_em: null },
    { forma: "pix", valor: 23.83, estornado_em: null },
    { forma: "debito", valor: 23.84, estornado_em: null },
    { forma: "credito", valor: 5, estornado_em: "2026-12-14T12:00:00Z" },
    { forma: "fiado", valor: 4, estornado_em: null },
  ];
  expect(formasPagamentoNfce("misto", 75.5, partes)).toEqual([
    { forma_pagamento: "01", valor_pagamento: 23.83 },
    { forma_pagamento: "17", valor_pagamento: 23.83 },
    { forma_pagamento: "04", valor_pagamento: 23.84 },
    { forma_pagamento: "05", valor_pagamento: 4 },
  ]);
});

test("NFC-e: venda dividida sem partes válidas cai no detPag único 99", () => {
  expect(formasPagamentoNfce("misto", 30, [{ forma: "pix", valor: 30, estornado_em: "2026-12-14T12:00:00Z" }]))
    .toEqual([{ forma_pagamento: "99", valor_pagamento: 30 }]);
});

test("NFC-e: partes que passam do total da nota viram vTroco, em centavos", () => {
  const detPag = formasPagamentoNfce("misto", 74.24, [
    { forma: "dinheiro", valor: 40.83, estornado_em: null },
    { forma: "pix", valor: 40.83, estornado_em: null },
  ]);
  expect(valorTrocoNfce(detPag, 74.24)).toBe(7.42);
});

test("NFC-e: venda de uma forma só, sem excesso, não tem troco", () => {
  expect(valorTrocoNfce(formasPagamentoNfce("pix", 42.5, []), 42.5)).toBe(0);
  expect(valorTrocoNfce([{ forma_pagamento: "01", valor_pagamento: 10 }], 12)).toBe(0);
});
