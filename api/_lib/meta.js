// Versão central da Graph API utilizada pela API de Conversões.
// v25.0: suporte publicado pela Meta até 29/07/2028.
export const META_GRAPH_VERSION = 'v25.0';

export function metaEventsUrl(pixel, token) {
  return `https://graph.facebook.com/${META_GRAPH_VERSION}/${pixel}/events?access_token=${encodeURIComponent(token)}`;
}
