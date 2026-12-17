# Mobile app

`apps/mobile` is an Expo Router app for iOS and Android. The map is MapLibre React Native. It draws the website's basemap style (`@snu-campus-map/campus/basemap`) over the tiles and fonts that the website's Worker serves, so the web and the app show the same map. Places, hours and messages come from `@snu-campus-map/campus`.

The app needs a development build, because MapLibre is a native module. Expo Go cannot run it.

```sh
vp run run:ios        # build, install and start on the iOS Simulator
vp run run:android    # the same on an Android emulator
vp run start          # Metro only, for a build that is already installed
```

Metro runs on a port from a hash of this checkout's path (`scripts/expo.ts`). Set `METRO_PORT` to choose another one.

`EXPO_PUBLIC_SITE_ORIGIN` selects the website that serves tiles, fonts and menus. The default is the deployed site.
