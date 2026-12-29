// Mensagens em en (padrão) e pt-BR; o idioma vem de --lang, EVREC_LANG ou da config.
// Messages in en (default) and pt-BR; language comes from --lang, EVREC_LANG or the config.

const CATALOG = {
  en: {
    'access.entering': 'Signing in (this part is not recorded)',
    'access.finalizing': 'Building the files',
    'access.afterLoginFailed': 'app access steps failed (afterLogin): {msg}',
    'access.manualMissing': 'this app uses manual login and there is no saved session yet; run: evrec login{app}',
    'login.refused': 'login refused{msg}',
    'login.incomplete': 'login did not finish (stopped at {path}). Account without access, MFA, password change or a non-standard screen (then define "login" in the config)',
    'login.remoteCreds': 'outside localhost, provide EVREC_EMAIL and EVREC_PASSWORD in the environment',
    'login.unknownUser': 'user "{user}" is not in the config; available: {list}',
    'config.unknownApp': 'app "{app}" is not in the config; available: {list}',
    'config.noBase': 'no URL: use --base, `baseURL` in the flow or the project config (evrec init)',
    'strip.stoppedAt': 'Stopped at: {step}',
    'strip.speedUp': 'Wait shown at {factor}x speed',
    'strip.condition': 'network {kind} (simulated)',
    'strip.error': 'ERROR',
    'check.mustReturnBool': 'check("{desc}") must return true or false; it returned {what}',
    'check.nothing': 'nothing (missing return?)',
    'highlight.mismatch': 'the text "{text}" does not match what is on screen',
    'highlight.invisible': 'nothing visible to highlight with "{text}"',
    'net.timeout': 'no request {re} matched the condition in {s}s',
    'finding.http': 'HTTP {status} on {target}',
    'finding.netFail': 'Network failure on {target}: {err}',
    'finding.slow': 'Slow response on {target}: {s} s',
    'finding.message': 'Error message on screen: "{text}"',
    'finding.broken': 'Broken text: "{text}"',
    'finding.i18n': 'Possible raw translation key on screen: "{text}"',
    'finding.image': 'Image failed to load: {src}',
    'finding.overflow': 'The page scrolls horizontally at {path}',
    'finding.loading': 'Loading for more than {s} s{where}',
    'finding.empty': 'Empty screen at {path}',
    'report.status': 'Status', 'report.env': 'Environment', 'report.date': 'Date', 'report.version': 'Tested version',
    'report.condition': 'Simulated condition', 'report.video': 'Video', 'report.stoppedAt': 'Stopped at',
    'report.steps': 'Steps', 'report.notDone': 'not finished', 'report.problem': 'Reproduced problem', 'report.checks': 'Checks',
    'report.findings': 'Problems detected automatically', 'report.notes': 'On-screen notes', 'report.speedups': '{n} wait(s) sped up in the video, labeled on screen.',
    'report.prints': 'Screenshots', 'report.network': 'Network', 'report.netErrors': 'Network errors', 'report.console': 'Console', 'report.noErrors': 'No errors.',
    'report.when': 'When', 'report.request': 'Request', 'report.time': 'Time', 'report.messages': 'Messages', 'report.keyMoment': 'Key moment',
    'report.uncommitted': 'with uncommitted local changes', 'report.noChecks': 'no checks: this is a demo, not a proof',
    'report.checksOk': '{ok} of {n} checks passed', 'report.reproduced': 'reproduced problem', 'report.findingsN': 'automatic findings ({n}):',
    'report.warning': 'warning', 'report.elements': 'elements on screen when it stopped:', 'report.folder': 'folder',
    'status.passed': 'passed', 'status.failed': 'failed', 'status.incomplete': 'incomplete',
    'warn.bigVideo': 'video above 10 MB: split the flow', 'warn.cleanupFailed': 'cleanup() failed, test data may be left over: {msg}',
    'scan.legend': 'OK: no problems · PROBLEM · DENIED: API returned 403 · EMPTY · REDIRECT · ERROR: did not open',
    'scan.title': 'Screen scan', 'scan.findings': 'Findings', 'scan.none': 'None.', 'scan.screen': 'Screen',
    'scan.noLinks': 'no links in the menu; pass --routes or `routes` in the config',
    'compare.usage': 'usage: evrec compare <before-dir> <after-dir>, or the name of a flow recorded with --label before and after',
  },
  'pt-BR': {
    'access.entering': 'Entrando na aplicação (esta parte não é gravada)',
    'access.finalizing': 'Gerando os arquivos',
    'access.afterLoginFailed': 'passos de acesso do app falharam (afterLogin): {msg}',
    'access.manualMissing': 'este app usa login manual e ainda não há sessão salva; rode: evrec login{app}',
    'login.refused': 'login recusado{msg}',
    'login.incomplete': 'login não concluiu (parou em {path}). Conta sem acesso à aplicação, MFA, troca de senha ou tela fora do padrão (nesse caso, defina "login" na config)',
    'login.remoteCreds': 'fora do localhost, informe EVREC_EMAIL e EVREC_PASSWORD no ambiente',
    'login.unknownUser': 'usuário "{user}" não está na config; há: {list}',
    'config.unknownApp': 'app "{app}" não está na config; há: {list}',
    'config.noBase': 'sem URL: use --base, `baseURL` no roteiro ou a config do projeto (evrec init)',
    'strip.stoppedAt': 'Parou em: {step}',
    'strip.speedUp': 'Espera exibida em {factor}x',
    'strip.condition': 'rede {kind} (simulada)',
    'strip.error': 'ERRO',
    'check.mustReturnBool': 'check("{desc}") precisa devolver true ou false; devolveu {what}',
    'check.nothing': 'nada (faltou o return?)',
    'highlight.mismatch': 'o texto "{text}" não corresponde ao que está na tela',
    'highlight.invisible': 'nada visível para destacar com "{text}"',
    'net.timeout': 'nenhuma requisição {re} atendeu à condição em {s}s',
    'finding.http': 'HTTP {status} em {target}',
    'finding.netFail': 'Falha de rede em {target}: {err}',
    'finding.slow': 'Resposta lenta em {target}: {s} s',
    'finding.message': 'Mensagem de erro na tela: "{text}"',
    'finding.broken': 'Texto quebrado: "{text}"',
    'finding.i18n': 'Possível chave de tradução na tela: "{text}"',
    'finding.image': 'Imagem não carregou: {src}',
    'finding.overflow': 'A página rola na horizontal em {path}',
    'finding.loading': 'Carregando há mais de {s} s{where}',
    'finding.empty': 'Tela vazia em {path}',
    'report.status': 'Status', 'report.env': 'Ambiente', 'report.date': 'Data', 'report.version': 'Versão testada',
    'report.condition': 'Condição simulada', 'report.video': 'Vídeo', 'report.stoppedAt': 'Parou em',
    'report.steps': 'Passos', 'report.notDone': 'não concluído', 'report.problem': 'Problema reproduzido', 'report.checks': 'Verificações',
    'report.findings': 'Problemas detectados automaticamente', 'report.notes': 'Anotações no vídeo', 'report.speedups': '{n} espera(s) acelerada(s) no vídeo, sinalizada(s) na tela.',
    'report.prints': 'Prints', 'report.network': 'Rede', 'report.netErrors': 'Erros de rede', 'report.console': 'Console', 'report.noErrors': 'Sem erros.',
    'report.when': 'Quando', 'report.request': 'Requisição', 'report.time': 'Tempo', 'report.messages': 'Mensagens', 'report.keyMoment': 'Momento principal',
    'report.uncommitted': 'com alterações locais ainda não commitadas', 'report.noChecks': 'sem verificações: isto é demonstração, não prova',
    'report.checksOk': '{ok} de {n} verificações aprovadas', 'report.reproduced': 'problema reproduzido', 'report.findingsN': 'achados automáticos ({n}):',
    'report.warning': 'aviso', 'report.elements': 'elementos na tela quando parou:', 'report.folder': 'pasta',
    'status.passed': 'aprovado', 'status.failed': 'reprovado', 'status.incomplete': 'incompleto',
    'warn.bigVideo': 'vídeo acima de 10 MB: divida o roteiro', 'warn.cleanupFailed': 'cleanup() falhou, pode ter sobrado massa de teste: {msg}',
    'scan.legend': 'OK: sem problemas · PROBLEM: com problema · DENIED: API negou (403) · EMPTY: vazia · REDIRECT: redirecionou · ERROR: não abriu',
    'scan.title': 'Varredura de telas', 'scan.findings': 'Achados', 'scan.none': 'Nenhum.', 'scan.screen': 'Tela',
    'scan.noLinks': 'nenhum link no menu; informe --routes ou `routes` na config',
    'compare.usage': 'uso: evrec compare <pasta-antes> <pasta-depois>, ou o nome de um roteiro gravado com --label before e after',
  },
};

let current = pick(process.env.EVREC_LANG ?? 'en');

/** Escolhe o catálogo mais próximo: pt-PT cai em pt-BR, o resto em en. */
/** Picks the closest catalog: pt-PT falls back to pt-BR, anything else to en. */
function pick(tag = 'en') { return /^pt/i.test(tag) ? 'pt-BR' : 'en'; }

export function setLocale(tag) { if (tag) current = pick(tag); return current; }
export const locale = () => current;

/** Traduz uma chave e preenche {variáveis}. */
/** Translates a key and fills {variables}. */
export function t(key, vars = {}) {
  const text = CATALOG[current][key] ?? CATALOG.en[key] ?? key;
  return text.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
}
