# A clear glass dashboard for Homepage

My setup for [Homepage](https://gethomepage.dev/), the self-hosted dashboard. The design is inspired by [LionCityGaming/homepage](https://github.com/LionCityGaming/homepage).

- **Wallpaper that follows the clock:** night, dawn, day and dusk.
- **Live tiles in the top bar:** Plex streams, downloads, waiting requests, container updates and problems. They only show up when there is something to say.
- **Plex progress:** a blue dot for direct play, green when the video is being converted, and a darker stretch for how far Plex has prepared the stream.
- **Releases tab:** a calendar with a coloured bar per title, and posters for the next 14 days. The regular and 4K copies of a title count as one.
- **CPU, GPU, temperature, power, network speed and disk space** at the top of every page.
- **Internet use from a UniFi console:** download, upload and latency, updated every 15 seconds.

## Screenshots

The numbers, names and dates in these are made up. The posters are real, but only of films and serials that are free to reuse, listed under the credits. They were taken before the UniFi card, the network tile and the Dockhand stacks count were added.

**Home, by day**

![The Home tab by day](screenshots/home-day.webp)

**Home, at night**

![The Home tab at night](screenshots/home-night.webp)

**Apps, at dusk**

![The Apps tab at dusk](screenshots/apps-dusk.webp)

**Releases, at dawn**

![The Releases tab at dawn](screenshots/releases-dawn.webp)

**On a phone**

<img src="screenshots/phone-night.webp" width="320" alt="The Home tab on a phone">

## Setup

1. Copy `.env.example` to `.env` and fill it in. For `NETWORK_PORT`, choose your own port from `ls /sys/class/net`.
2. In `compose.yaml`, set the path of your main storage pool, and put Homepage on the same Docker network as your apps.
3. In `config/services.yaml`, remove what you don't run and check the container names and ports.
4. Run `docker compose up -d` and open port 3000.

If you share your own copy, never add `.env` to it.

## Good to know

- `config/custom.js` finds tiles by name: NAS, Backup NAS, Tautulli, Seerr, SABnzbd, qBittorrent, UniFi, Dockhand and Beszel. UniFi has to stay in the Infrastructure group. If you rename one, change it there too. The two NAS names and Dockhand are also in `config/custom.css`.
- The SABnzbd and qBittorrent cards update every 15 seconds. `custom.js` also repeats their green highlight rules from `services.yaml`, so change both together.
- The top bar labels (CPU, Temp, Tank, Optane) are in `custom.css` and go by position, so keep the order in `widgets.yaml`. Tank and Optane are my two storage pools.
- The GPU, power and network figures come from the small `gpu-stats` container, which needs an Intel GPU. Without one they all show a dash. The network figures are the server's own port, local traffic included. Its connection is on the Beszel tile.
- The UniFi card needs your own API key. Make it in the UniFi Network app on the console itself, under Settings > Control Plane > Integrations (the place can differ by version). A key from unifi.ui.com may not work.
- Latency is the first monitor on the console's WAN list, ping.ui.com on mine. It turns amber above 5 ms and red above 10 ms. Download and upload turn amber above 2 Gbit/s, set as `FAST` in `custom.js`.
- The glass tab bar expects three tabs.
- The TrueNAS cards use API keys. TrueNAS limits logins, and its widget signs in on every page load. Reloading many times in a row can make it stop answering for a minute.
- Homepage can see every container through the Docker socket. Put it behind a sign-in page if you open it to the internet.
- Add `?sky=night`, `dawn`, `day` or `dusk` to the address to see a wallpaper, and `?live=demo` for sample tiles or `?live=0` for none.
- The worm in the top left corner is drawn by `custom.css`. The comment there says how to bring back the shark fin.

## License and credits

[MIT](LICENSE). The clear glass styling and the day and night wallpapers come from or closely follow [LionCityGaming/homepage](https://github.com/LionCityGaming/homepage), also [MIT](licenses/LionCityGaming-MIT.txt). The shark fin is from [Material Design Icons](https://pictogrammers.com/library/mdi/) (Apache 2.0).

Posters in the screenshots, all from Wikimedia Commons: *Big Buck Bunny* is (c) copyright Blender Foundation ([peach.blender.org](https://peach.blender.org)), under [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), and shown scaled and cropped. The posters of *The Perils of Pauline*, *Fantômas*, *Metropolis*, *The Phantom of the Opera*, *The Lost World*, *Sherlock Jr.* and *The Thief of Bagdad* are marked there as public domain.

App icons are loaded by Homepage and are not included here. App names and logos belong to their owners.
