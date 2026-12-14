import { expect, test } from 'bun:test';
import { consumirLimites, exigirLimiteDaBusca } from '../src/lib/limite-consulta.server';

function adminComLimite(respostas: Record<string, { data: unknown; error: unknown }> = {}) {
  const chamadas: any[] = [];
  return { chamadas, rpc: async (fn: string, args: any) => {
    chamadas.push({ fn, args });
    return respostas[args._chave] ?? { data: true, error: null };
  } };
}

test('busca pública conta por IP (10/min) e por celular (5/min)', async () => {
  const admin = adminComLimite();
  await exigirLimiteDaBusca(admin, new Headers({ 'x-forwarded-for': '1.2.3.4, 10.0.0.1' }), '(21) 98887-5050', 'login');
  expect(admin.chamadas).toEqual([
    { fn: 'consumir_limite', args: { _chave: 'ip:1.2.3.4:login', _max: 10, _janela_seg: 60 } },
    { fn: 'consumir_limite', args: { _chave: 'cel:21988875050:login', _max: 5, _janela_seg: 60 } },
  ]);
});

test('sem IP, a chave é ip:desconhecido e o limite vale assim mesmo', async () => {
  const admin = adminComLimite({ 'ip:desconhecido:pedido': { data: false, error: null } });
  await expect(exigirLimiteDaBusca(admin, undefined, '21988875050', 'pedido')).rejects.toThrow('Muitas tentativas. Aguarde um minuto e tente de novo.');
});

test('acima do limite do celular: "Muitas tentativas"', async () => {
  const admin = adminComLimite({ 'cel:21988875050:login': { data: false, error: null } });
  await expect(exigirLimiteDaBusca(admin, new Headers(), '21988875050', 'login')).rejects.toThrow('Muitas tentativas. Aguarde um minuto e tente de novo.');
});

test('falha ao contar recusa (o limite nunca é pulado)', async () => {
  const admin = adminComLimite({ 'conta:x:entrar': { data: null, error: { message: 'x' } } });
  await expect(consumirLimites(admin, [{ chave: 'conta:x:entrar', max: 5 }])).rejects.toThrow('Não foi possível conferir as tentativas');
});
