import { expect, test } from 'bun:test';
import { MSG_FORA_DA_AREA, criarTravaDeEnvio, dialogoTaxaMudou } from '../src/lib/taxa-mudou.shared';

/**
 * D2 (decisões do Ryan): quando o servidor recusa o pedido porque a taxa mudou (R27), a tela
 * do pedido (visitante pelo link e cliente logado) mostra um diálogo de confirmação, não um
 * toast. O reenvio leva a taxa nova como taxa_esperada.
 */
const fmt = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const sp = (s: string) => s.replace(/\s/g, ' ');

test('D2: diálogo com taxa antiga → nova, o total novo e os dois botões', () => {
  const d = dialogoTaxaMudou({ anterior: 5, nova: 7.5, total: 17.5 }, fmt);
  expect(d.titulo).toBe('A taxa de entrega mudou');
  expect(sp(d.taxaAnterior)).toBe('R$ 5,00');
  expect(sp(d.taxaNova)).toBe('R$ 7,50');
  expect(sp(d.total)).toBe('R$ 17,50');
  expect(d.confirmar).toBe('Confirmar e enviar');
  expect(d.voltar).toBe('Voltar');
  expect(d.taxaParaReenvio).toBe(7.5);
});

test('D2: sem taxa vista antes (o navegador não conseguiu calcular), a antiga aparece como "não calculada"', () => {
  const d = dialogoTaxaMudou({ anterior: null, nova: 9, total: 19 }, fmt);
  expect(d.taxaAnterior).toBe('não calculada');
  expect(d.taxaParaReenvio).toBe(9);
});

test('D2: a recusa por endereço fora da área tem mensagem fixa, para a tela abrir o diálogo', () => {
  expect(MSG_FORA_DA_AREA).toBe('Seu endereço está fora da área de entrega.');
});

test('trava de envio: "Confirmar e enviar" solta na hora, e o atraso do envio anterior não solta o reenvio', async () => {
  const trava = criarTravaDeEnvio(20);
  expect(trava.tentar()).toBe(true);
  expect(trava.tentar()).toBe(false); // clique duplo
  trava.soltarDepois();                // fim do 1º envio (recusado: a taxa mudou)
  trava.soltarAgora();                 // "Confirmar e enviar"
  expect(trava.tentar()).toBe(true);   // reenvio em andamento
  await new Promise((r) => setTimeout(r, 40)); // o atraso do 1º envio já teria vencido
  expect(trava.tentar()).toBe(false);  // e não soltou a trava do reenvio
  trava.soltarDepois();
  await new Promise((r) => setTimeout(r, 40));
  expect(trava.tentar()).toBe(true);
});
