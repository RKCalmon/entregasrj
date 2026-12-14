import { expect, test } from 'bun:test';
import { cadastrosDoCliente } from '../src/lib/vinculo-cliente.shared';

const base = { cpf: null, telefone: null, whatsapp: null, portal_usuario_id: null };
const conta = { userId: 'eu', cpf: '11111111111', celularLogin: null };

test('conta por CPF: liga só o cadastro com o mesmo CPF; o achado pelo celular dele só lista a loja (R15)', () => {
  const r = cadastrosDoCliente([
    { ...base, id: 'a', deposito_id: 'L1', cpf: '11111111111', telefone: '21999990000' },
    { ...base, id: 'b', deposito_id: 'L2', telefone: '21999990000' },
  ], conta);
  expect(r.ligar).toEqual(['a']);
  expect(r.lojas.sort()).toEqual(['L1', 'L2']);
});

test('conta por celular: liga o cadastro com o celular do login; outro celular do cadastro só lista (R15)', () => {
  const r = cadastrosDoCliente([
    { ...base, id: 'a', deposito_id: 'L1', telefone: '21988887777', whatsapp: '21955554444' },
    { ...base, id: 'b', deposito_id: 'L2', whatsapp: '21988887777' },
    { ...base, id: 'c', deposito_id: 'L3', telefone: '21955554444' },
  ], { userId: 'eu', cpf: null, celularLogin: '21988887777' });
  expect(r.ligar.sort()).toEqual(['a', 'b']);
  expect(r.lojas.sort()).toEqual(['L1', 'L2', 'L3']);
});

test('não toma cadastro de outra conta nem com outro CPF', () => {
  const r = cadastrosDoCliente([
    { ...base, id: 'a', deposito_id: 'L1', cpf: '11111111111', portal_usuario_id: 'outro' },
    { ...base, id: 'b', deposito_id: 'L2', cpf: '22222222222', telefone: '21999990000' },
    { ...base, id: 'c', deposito_id: 'L3', portal_usuario_id: 'eu' },
  ], conta);
  expect(r.ligar).toEqual([]);
  expect(r.lojas).toEqual(['L3']);
});
