# Checkout FDL e Auto Pro — revisão, não produção
- Mudanças visuais apenas /fdl e /ap sem item avulso; preservar capas, preço, bumps e entrega Resend.
- WhatsApp opcional, checkbox desmarcado, telefone só quando opt-in; uma recuperação aos 15 min, uma entrega por pedido aprovado.
- Variáveis necessárias: WA_FDL_ENABLED=1, WA_AP_ENABLED=1 (habilitação independente por produto), EVOLUTION_URL, EVOLUTION_INSTANCE, EVOLUTION_API_KEY, QSTASH_TOKEN, WA_JOB_SECRET (aleatório forte), WA_JOB_URL=https://<preview>/api/status, WA_CHECKOUT_BASE=https://<preview>, WA_TEST_PHONE (destinatário de teste autorizado). Não ativar em produção sem homologação e confirmação do usuário. Não colocar segredos no GitHub.
- Configure Preview isolado com credenciais de teste MP/Redis/Resend; QStash precisa acessar callback (se protegido, configurar acesso autorizado).
- Homologar: mobile Android/iOS, dois bumps/total, Pix válido, copiar/reabrir, expirar, pagamento aprovado antes/depois de 15 min, nenhum envio sem opt-in, entrega em cartão/Pix, duplicidade, falha Evolution, opt-out, e-mails atuais e outros produtos.
- Fotos reais dos sócios ainda pendentes; confirmar instalação iPhone/Android e nome exato exibido no banco. Links de recuperação usam token aleatório no fragmento e expiram em 24h; não compartilhe.
- O módulo WA usa fila QStash; sem repetição automática de envio de resultado ambíguo para evitar spam. Consultar logs e revisar falhas manualmente.
- Futuros lotes: instrumentação de latência, fila de recuperação Resend/dashboard sem alterar contrato atual, idempotência estável de criação de pedidos, métricas por sessão e provas sociais autorizadas.

- Auto Pro: 80 fórmulas em 5 categorias, 25 Linha Pesada, 51 insumos, acesso vitalício conforme PV; identidade grafite/laranja. Validar links e instalação do app. Lembrete e entrega personalizados por produto; retomar Pix somente na rota correspondente. Testar ambos com mesmo número de suporte, sem misturar pedidos.

- Confirmação Pix com link seguro e app; CHECKOUT_PEDIDO_EMAIL=1 habilita novos e-mails; Preview exige WA_TEST_EMAIL autorizado. Fórmula Exclusiva: mensagem própria 60s após aceitação da entrega principal em cada canal; compra avulsa recebe formulário na entrega única. Links ?view=exclusiva dependem das branches de revisão dos apps. Homologar tudo junto. Fluxo de solicitação existente preservado.
