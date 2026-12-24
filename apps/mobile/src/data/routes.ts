import { router, type Href } from "expo-router"
import * as WebBrowser from "expo-web-browser"
import { routeForLink } from "./link-routes"
import { webLink } from "./links"

export function openLink(link: string | null | undefined) {
  if (!link) return
  const route = routeForLink(link)
  if (route) return router.push(route as Href)
  if (link.startsWith("/")) void WebBrowser.openBrowserAsync(webLink(link))
  else if (/^https:\/\//.test(link)) void WebBrowser.openBrowserAsync(link)
}
