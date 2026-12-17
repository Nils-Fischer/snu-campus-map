/** The website that serves the basemap tiles, fonts and the menu API. Set
    EXPO_PUBLIC_SITE_ORIGIN to use another one, such as a local Worker. */
export const SITE_ORIGIN =
  process.env.EXPO_PUBLIC_SITE_ORIGIN ?? "https://gwanak-passport.nils-fischer7.workers.dev";
