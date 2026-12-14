# Navalha & Estilo — Site de Barbearia

Site completo de barbearia feito só com **HTML, CSS e JavaScript vanilla**
(sem build, sem dependências): página institucional + agendamento online em
etapas + agenda local.

> ⚠️ O conteúdo ("Navalha & Estilo", preços, barbeiros, endereço etc.) é
> **de exemplo**, feito para ser trocado pelos dados reais da barbearia.

## Como rodar

**Opção 1 — direto no navegador:** abra o arquivo `index.html` com dois
cliques. Funciona, mas alguns navegadores tratam `localStorage` de arquivos
locais de forma separada por arquivo.

**Opção 2 — servidor local (recomendado):** na pasta do projeto, rode um
destes comandos e abra o endereço indicado no navegador:

```bash
# Python 3
python3 -m http.server 8000
# depois abra http://localhost:8000

# ou, com Node
npx serve .
```

## Como editar os dados da barbearia

Tudo fica no objeto **`CONFIG`** no topo do arquivo **`app.js`**:

| Campo | O que é |
|---|---|
| `shopName` | Nome da barbearia (aparece no site inteiro) |
| `address` | Endereço (use `\n` para quebrar a linha) |
| `whatsapp` / `whatsappDisplay` | WhatsApp da loja: só dígitos com DDI+DDD / versão para exibição |
| `instagram` / `instagramUrl` | @ e link do Instagram |
| `openingHours` | Horários por dia da semana (`0` = domingo … `6` = sábado; `null` = fechado) |
| `services` | Lista de serviços: `id`, `name`, `description`, `price` (reais) e `durationMinutes` |
| `barbers` | Lista de barbeiros: `id`, `name`, `specialty` e `bio` |
| `bookingDaysAhead` | Quantos dias à frente aparecem no agendamento |
| `slotIntervalMinutes` | Intervalo entre horários oferecidos |
| `leadTimeMinutes` | Antecedência mínima para agendar no mesmo dia |

Salve o arquivo e recarregue a página — serviços, barbeiros, preços e
horários do site inteiro são montados a partir do `CONFIG`.

## Como funciona o agendamento

1. **Serviço** → 2. **Barbeiro** (ou "qualquer barbeiro") →
   3. **Dia e horário** → 4. **Nome e WhatsApp** → confirmação.

- Domingo (e qualquer dia com `null` em `openingHours`) não aparece.
- Horários que **conflitam** com um agendamento existente do mesmo barbeiro
  (considerando a duração do serviço) somem da lista. Cancelar um
  agendamento libera o horário de novo.
- Com "qualquer barbeiro", o horário só some quando **todos** estão
  ocupados, e o sistema atribui o primeiro barbeiro livre.

## Agenda local (sem backend)

Os agendamentos ficam salvos no **`localStorage` do navegador** de quem
acessou a página (chave `navalha-estilo:appointments:v1`). Na seção
**Agenda** dá para filtrar (próximos / hoje / todos), **confirmar**,
**concluir**, **cancelar** e chamar o cliente no WhatsApp.

⚠️ **Limitação importante:** como não há servidor/banco de dados, cada
navegador tem sua própria agenda. Um cliente agendando do celular dele não
aparece no computador da barbearia, e limpar os dados do navegador apaga os
agendamentos. Para uso real com vários clientes, o próximo passo é ligar um
backend (ex.: uma API com banco de dados) e trocar as funções
`loadAppointments`/`saveAppointments` em `app.js` por chamadas a essa API —
a lógica de conflito de horários já está separada e reaproveitável.

## Estrutura

```
.
├── index.html   # estrutura da página
├── styles.css   # visual (tema escuro, responsivo)
├── app.js       # CONFIG + lógica de agendamento/agenda
└── README.md    # este arquivo
```

Sem imagens externas: o visual usa só CSS, gradientes e SVG inline.

## Acessibilidade

Labels nos campos, foco visível, contraste alto, navegação por teclado nas
etapas (botões com `aria-pressed`), link "pular para o conteúdo" e layout
responsivo para celular.
