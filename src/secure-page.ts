/** Anyone on the way can change a page that came over plain HTTP, and read what is typed there. */
export function assertSecurePage(): void {
  if (globalThis.isSecureContext === false) {
    throw new Error('PINs need HTTPS. Open this page over HTTPS or on this computer itself. Nothing was sent.')
  }
}
