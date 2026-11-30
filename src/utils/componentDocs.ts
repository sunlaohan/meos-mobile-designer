import libraryPackage from 'meri-mobile/package.json';

export function getComponentDocsUrl(docsPath: string) {
  const url = new URL(libraryPackage.homepage);
  url.hash = `/zh-CN/${docsPath.replace(/^\/+/, '')}`;
  return url.href;
}
