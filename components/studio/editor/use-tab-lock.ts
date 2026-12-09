"use client"

/**
 * One writer per draft, across tabs.
 *
 * Two tabs on the same draft is the classic way to lose an afternoon: both save,
 * the later write wins, and the other tab's paragraphs are gone. BroadcastChannel
 * is the cheap detector: the tab that speaks first holds the draft, answers
 * "held" to a newcomer, and keeps answering with a heartbeat. A tab that hears
 * nothing for a few seconds assumes the holder died (a killed tab cannot say
 * goodbye) and takes over.
 *
 * The server's version guard is the second line of defence: even if two tabs do
 * save, the stale one gets a 409 instead of overwriting.
 */

import { useCallback, useEffect, useRef, useState } from "react"

type Message =
  | { type: "hello"; tab: string }
  | { type: "held"; tab: string }
  | { type: "alive"; tab: string }
  | { type: "takeover"; tab: string }
  | { type: "bye"; tab: string }

const HEARTBEAT_MS = 2000
const SILENCE_LIMIT_MS = 6500

export function useTabLock(key: string, enabled: boolean) {
  const [holder, setHolder] = useState<string | null>(null)
  const tabId = useRef<string>("")
  const channel = useRef<BroadcastChannel | null>(null)
  const isHolder = useRef(true)
  const lastHeard = useRef<number>(Date.now())

  if (!tabId.current) {
    tabId.current = `tab-${Math.random().toString(36).slice(2, 10)}`
  }

  useEffect(() => {
    if (!enabled || typeof window === "undefined" || typeof BroadcastChannel === "undefined") return
    const name = `studio-lock:${key}`
    const bus = new BroadcastChannel(name)
    channel.current = bus
    isHolder.current = true
    lastHeard.current = Date.now()

    const send = (message: Message) => {
      try {
        bus.postMessage(message)
      } catch {
        /* a closed channel must not break the editor */
      }
    }

    bus.onmessage = (event: MessageEvent<Message>) => {
      const message = event.data
      if (!message || message.tab === tabId.current) return
      lastHeard.current = Date.now()

      if (message.type === "hello") {
        if (isHolder.current) send({ type: "held", tab: tabId.current })
        return
      }
      if (message.type === "held" || message.type === "alive") {
        // Someone else is writing here. Stand down and say who.
        if (message.type === "held" || !isHolder.current) {
          isHolder.current = false
          setHolder(message.tab)
        }
        return
      }
      if (message.type === "takeover") {
        // The other tab has been given the draft: stop writing and say so.
        isHolder.current = false
        setHolder(message.tab)
        return
      }
      if (message.type === "bye" && !isHolder.current) {
        // The holder closed cleanly: this tab may take the draft back.
        isHolder.current = true
        setHolder(null)
      }
    }

    // Announce, then give the holder a moment to answer.
    send({ type: "hello", tab: tabId.current })
    const settle = window.setTimeout(() => {
      if (isHolder.current) setHolder(null)
    }, 350)

    const heartbeat = window.setInterval(() => {
      if (isHolder.current) {
        send({ type: "alive", tab: tabId.current })
        return
      }
      // The holder has gone quiet: a killed tab cannot send "bye".
      if (Date.now() - lastHeard.current > SILENCE_LIMIT_MS) {
        isHolder.current = true
        setHolder(null)
        send({ type: "hello", tab: tabId.current })
      }
    }, HEARTBEAT_MS)

    const goodbye = () => {
      if (isHolder.current) send({ type: "bye", tab: tabId.current })
    }
    window.addEventListener("pagehide", goodbye)

    return () => {
      window.clearTimeout(settle)
      window.clearInterval(heartbeat)
      window.removeEventListener("pagehide", goodbye)
      goodbye()
      try {
        bus.close()
      } catch {
        /* already closed */
      }
      channel.current = null
    }
  }, [enabled, key])

  /** "Open here instead": tell the other tab to stand down and take the draft. */
  const takeover = useCallback(() => {
    isHolder.current = true
    setHolder(null)
    lastHeard.current = Date.now()
    try {
      channel.current?.postMessage({ type: "takeover", tab: tabId.current } satisfies Message)
    } catch {
      /* ignore */
    }
  }, [])

  return { blocked: holder !== null, takeover }
}
