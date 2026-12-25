// Vite's `?inline` gives a stylesheet as a string and does not add it to the page.
declare module '*.css?inline' {
  const css: string
  export default css
}
