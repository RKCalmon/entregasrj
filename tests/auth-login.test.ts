import { expect, test } from "bun:test";
import { emailDeIdentificador, mapearCandidatos } from "../src/lib/auth-login.shared";
import { assinarTokenLogin, chaveDeLimite, ipDaRequisicao, lerTokenLogin } from "../src/lib/auth-login.shared";

test('telefone 21988875050 do Entregador teste 1 resolve a mesma conta do CPF, sem CPF nem e-mail no candidato', () => {
  const [c] = mapearCandidatos([{ nome: 'Entregador teste 1', telefone: '21988875050', cpf: '16383586807', email_acesso: '16383586807@gestao.local', conta_id: 'conta' }]);
  expect(c.contaId).toBe('conta');
  expect(c.nome).toBe('Entregador');
  expect('cpf' in c).toBe(false);
  expect('email' in c).toBe(false);
  expect(JSON.stringify(c)).not.toContain('16383586807');
});

test('cadastro sem conta de acesso entra sem conta (contaId nulo)', () => {
  const [c] = mapearCandidatos([{ telefone: null, whatsapp: '21988875050', cpf: '16383586807' }]);
  expect(c.contaId).toBeNull();
  expect(emailDeIdentificador('16383586807', 'cpf')).toBe('16383586807@gestao.local');
});

test('conta vinculada prevalece sobre CPF ou telefone antigos', () => {
  const cs = mapearCandidatos([
    { cpf: '40621290947', telefone: '21988875050', email_acesso: 'tel21988875052@gestao.local', conta_id: 'conta-tel' },
    { cpf: '40621290947', telefone: '21988875050', email_acesso: 'tel21988875052@gestao.local', conta_id: 'conta-tel' },
  ]);
  expect(cs.map((c) => c.contaId)).toEqual(['conta-tel']);
});

test("o mesmo celular usado por pessoas diferentes vira lista de escolha, nunca bloqueio", () => {
  const candidatos = mapearCandidatos([
    { cpf: "09290905190", nome: "beto silva", deposito_id: "a", depositos: { nome: "CALMON" }, conta_id: 'c1', email_acesso: '09290905190@gestao.local' },
    { cpf: "83840419700", nome: "Beto", deposito_id: "b", depositos: { nome: "DEPÓSITO TESTE" }, conta_id: 'c2', email_acesso: '83840419700@gestao.local' },
  ]);
  expect(candidatos).toEqual([
    { contaId: 'c1', loja: 'CALMON', nome: 'beto' },
    { contaId: 'c2', loja: 'DEPÓSITO TESTE', nome: 'Beto' },
  ]);
});

test("cliente cadastrado em vários depósitos é oferecido uma única vez", () => {
  const candidatos = mapearCandidatos([
    { cpf: "20071329749", nome: "Miriam", deposito_id: "a", depositos: { nome: "DEPÓSITO TESTE" } },
    { cpf: "20071329749", nome: "Miriam", deposito_id: "b", depositos: { nome: "CALMON" } },
  ]);
  expect(candidatos.length).toBe(1);
});

test("cliente sem CPF é identificado pelo celular e não colide com CPF", () => {
  const candidatos = mapearCandidatos([
    { cpf: null, telefone: "21999891560", nome: "Sem CPF", deposito_id: "a", depositos: { nome: "CALMON" } },
    { cpf: null, telefone: "21999891560", nome: "Sem CPF", deposito_id: "b", depositos: { nome: "TESTE" } },
  ]);
  expect(candidatos.length).toBe(1);
  expect(emailDeIdentificador("21999891560", "telefone")).toBe("tel21999891560@gestao.local");
  expect(emailDeIdentificador("20071329749", "cpf")).toBe("20071329749@gestao.local");
});

test('token de login (R26): corpo cifrado (AES-GCM), com validade, e recusado se alterado, vencido ou com outra chave', async () => {
  const agora = 1_800_000_000_000;
  const uuid = '0f8fad5b-d9cb-469f-a165-70867728950e';
  const token = await assinarTokenLogin(uuid, 'segredo', agora);
  expect(token).not.toContain('segredo');
  expect(await lerTokenLogin(token, 'segredo', agora + 60_000)).toBe(uuid);
  // Opaco: nenhuma parte contém nem decodifica para o uuid (ou o CPF), nem para o prazo.
  const decodificado = token.split('.').map((p) => Buffer.from(p, 'base64url').toString('latin1')).join('|');
  for (const texto of [token, decodificado]) {
    expect(texto).not.toContain(uuid);
    expect(texto).not.toContain(uuid.replace(/-/g, ''));
    expect(texto).not.toContain(String(agora + 10 * 60_000));
  }
  const cpf = await assinarTokenLogin('cpf:16383586807', 'segredo', agora);
  expect(cpf + Buffer.from(cpf.split('.')[1] ?? '', 'base64url').toString('latin1')).not.toContain('16383586807');
  expect(await lerTokenLogin(cpf, 'segredo', agora)).toBe('cpf:16383586807');
  // IV aleatório: o mesmo alvo nunca gera o mesmo token.
  expect(await assinarTokenLogin(uuid, 'segredo', agora)).not.toBe(token);
  // Vale 10 minutos.
  expect(await lerTokenLogin(token, 'segredo', agora + 10 * 60_000 + 1)).toBeNull();
  expect(await lerTokenLogin(token, 'outra-chave', agora)).toBeNull();
  // Alterado: qualquer byte do IV ou do texto cifrado.
  const [iv, cifra] = token.split('.');
  const trocar = (t: string) => { const b = Buffer.from(t, 'base64url'); b[0] ^= 1; return b.toString('base64url'); };
  expect(await lerTokenLogin(`${trocar(iv)}.${cifra}`, 'segredo', agora)).toBeNull();
  expect(await lerTokenLogin(`${iv}.${trocar(cifra)}`, 'segredo', agora)).toBeNull();
  expect(await lerTokenLogin(`${iv}.${cifra.slice(0, -2)}`, 'segredo', agora)).toBeNull();
  expect(await lerTokenLogin('lixo', 'segredo', agora)).toBeNull();
  expect(await lerTokenLogin('', 'segredo', agora)).toBeNull();
});

test('IP da requisição (R25): cf-connecting-ip, depois x-real-ip, depois o ÚLTIMO salto do x-forwarded-for; sem IP, "desconhecido"', () => {
  expect(ipDaRequisicao(new Headers({ 'x-forwarded-for': '6.6.6.6, 1.2.3.4', 'cf-connecting-ip': '5.6.7.8' }))).toBe('5.6.7.8');
  expect(ipDaRequisicao(new Headers({ 'x-real-ip': '9.9.9.9', 'x-forwarded-for': '6.6.6.6, 1.2.3.4' }))).toBe('9.9.9.9');
  expect(ipDaRequisicao(new Headers({ 'x-forwarded-for': ' 6.6.6.6 , 1.2.3.4 ' }))).toBe('1.2.3.4');
  expect(ipDaRequisicao(new Headers({ 'x-forwarded-for': '1.2.3.4' }))).toBe('1.2.3.4');
  expect(ipDaRequisicao(new Headers())).toBe('desconhecido');
  expect(ipDaRequisicao(undefined)).toBe('desconhecido');
  expect(chaveDeLimite('ip', '1.2.3.4', 'login')).toBe('ip:1.2.3.4:login');
  expect(chaveDeLimite('cel', '(21) 98887-5050', 'login')).toBe('cel:21988875050:login');
});

test('prefere cf-connecting-ip a um x-forwarded-for forjado', () => {
  // O cliente manda XFF falso; o Cloudflare acrescenta o IP real ao fim e grava cf-connecting-ip.
  const h = new Headers({ 'x-forwarded-for': '10.10.10.10, 203.0.113.7', 'cf-connecting-ip': '203.0.113.7' });
  expect(ipDaRequisicao(h)).toBe('203.0.113.7');
  expect(ipDaRequisicao(new Headers({ 'x-forwarded-for': '10.10.10.10, 203.0.113.7' }))).toBe('203.0.113.7');
});

// ---- Servidor: candidatos e entrada pelo token ----
import { candidatosDoIdentificador, entrarComToken } from "../src/lib/auth-login.server";

const SEGREDO = 'chave-de-servico-de-teste';

function adminDeLogin(t: { clientes?: any[]; funcionarios?: any[]; profiles?: any[]; users?: Record<string, string> }) {
  const limites: string[] = [];
  return {
    limites,
    rpc: async (fn: string, args: any) => { if (fn === 'consumir_limite') limites.push(args._chave); return { data: true, error: null }; },
    auth: { admin: { getUserById: async (id: string) => (t.users?.[id]
      ? { data: { user: { id, email: t.users[id] } }, error: null }
      : { data: { user: null }, error: { message: 'User not found' } }) } },
    from(table: string) {
      const filtros: Array<(r: any) => boolean> = [];
      const linhas = () => ((t as any)[table] ?? []).filter((r: any) => filtros.every((f) => f(r)));
      const chain: any = {
        select: () => chain,
        eq: (k: string, v: unknown) => { filtros.push((r) => r[k] === v); return chain; },
        or: (expr: string) => {
          const valores = [...expr.matchAll(/(\w+)\.eq\.(\d+)/g)].map((m) => [m[1], m[2]]);
          filtros.push((r) => valores.some(([k, v]) => r[k] === v));
          return chain;
        },
        maybeSingle: async () => ({ data: linhas()[0] ?? null, error: null }),
        then: (done: any) => Promise.resolve({ data: linhas(), error: null }).then(done),
      };
      return chain;
    },
  };
}

test('busca por celular devolve só token, loja e primeiro nome; o token leva à conta', async () => {
  const admin = adminDeLogin({
    clientes: [
      { cpf: '09290905190', telefone: '21988875050', nome: 'Beto Silva', deposito_id: 'a', portal_usuario_id: 'c1', depositos: { nome: 'CALMON' } },
      { cpf: '83840419700', telefone: '21988875050', nome: 'Beto Souza', deposito_id: 'b', portal_usuario_id: 'c2', depositos: { nome: 'TESTE' } },
    ],
    profiles: [{ id: 'c1', email: '09290905190@gestao.local' }, { id: 'c2', email: '83840419700@gestao.local' }],
  });
  const res = await candidatosDoIdentificador(admin, '21988875050', SEGREDO);
  expect(res.candidatos.map((c) => Object.keys(c).sort())).toEqual([['loja', 'nome', 'token'], ['loja', 'nome', 'token']]);
  expect(res.candidatos.map((c) => [c.loja, c.nome])).toEqual([['CALMON', 'Beto'], ['TESTE', 'Beto']]);
  expect(JSON.stringify(res)).not.toMatch(/09290905190|83840419700|gestao\.local/);
  const anon = { auth: { signInWithPassword: async (p: any) => ({ data: { session: p.email === '09290905190@gestao.local' && p.password === 'certa' ? { access_token: 'a', refresh_token: 'r', user: {} } : null }, error: p.password === 'certa' ? null : { message: 'Invalid login credentials' } }) } };
  const adminEntrar = adminDeLogin({ users: { c1: '09290905190@gestao.local' } });
  expect(await entrarComToken(adminEntrar, anon, SEGREDO, res.candidatos[0].token, 'certa')).toEqual({ access_token: 'a', refresh_token: 'r' });
  await expect(entrarComToken(adminEntrar, anon, SEGREDO, res.candidatos[0].token, 'errada')).rejects.toThrow('CPF/celular ou senha incorretos');
  // Minor 4: o limite por conta é pelo e-mail de acesso resolvido (o mesmo balde para CPF e celular).
  expect(adminEntrar.limites).toEqual(['conta:09290905190@gestao.local:entrar', 'conta:09290905190@gestao.local:entrar']);
  const doCpf = await candidatosDoIdentificador(adminDeLogin({}), '09290905190', SEGREDO);
  const adminCpf = adminDeLogin({});
  await entrarComToken(adminCpf, anon, SEGREDO, doCpf.candidatos[0].token, 'certa');
  expect(adminCpf.limites).toEqual(['conta:09290905190@gestao.local:entrar']);
});

test('busca por CPF não consulta nada que revele a conta: um candidato sem nome; CPF sem conta só falha no login, com a mesma mensagem', async () => {
  const admin = adminDeLogin({ profiles: [] });
  const res = await candidatosDoIdentificador(admin, '16383586807', SEGREDO);
  expect(res.candidatos.length).toBe(1);
  expect(res.candidatos[0].nome).toBe('');
  const anon = { auth: { signInWithPassword: async () => ({ data: { session: null }, error: { message: 'x' } }) } };
  await expect(entrarComToken(adminDeLogin({}), anon, SEGREDO, res.candidatos[0].token, 'qualquer')).rejects.toThrow('CPF/celular ou senha incorretos');
});

test('token alterado ou de outra chave é recusado antes de qualquer login', async () => {
  let tentou = false;
  const anon = { auth: { signInWithPassword: async () => { tentou = true; return { data: { session: null }, error: null }; } } };
  const admin = adminDeLogin({ users: { c1: 'x@gestao.local' } });
  await expect(entrarComToken(admin, anon, SEGREDO, 'abc.def', 'senha')).rejects.toThrow();
  expect(tentou).toBe(false);
});

test('cadastro do celular sem conta de acesso: mensagem de pedir acesso; celular desconhecido: não encontrado', async () => {
  const semConta = adminDeLogin({ clientes: [{ cpf: null, telefone: '21999990000', nome: 'Ana', deposito_id: 'a', portal_usuario_id: null, depositos: { nome: 'L' } }] });
  await expect(candidatosDoIdentificador(semConta, '21999990000', SEGREDO)).rejects.toThrow('ainda não possui acesso');
  await expect(candidatosDoIdentificador(adminDeLogin({}), '21999990001', SEGREDO)).rejects.toThrow('Celular não encontrado.');
});
