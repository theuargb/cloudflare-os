import { createFileRoute } from "@tanstack/react-router";
import { homePromptFromSearch } from "../homePrompt";
import { HomePageContent } from "./index";

/**
 * A new chat: the Home composer on its own route, for a shell app whose own home replaces the
 * Workshop Home (the shell layout opens it in its side panel). `send` sends `prompt` at once
 * (shell app `sendPrompt`); without it the prompt only seeds the composer.
 */
export const Route = createFileRoute("/chat")({
  component: ChatPage,
  validateSearch: (search: Record<string, unknown>): { prompt?: string; send?: true } => ({
    prompt: homePromptFromSearch(search.prompt),
    send: search.send === true || search.send === "true" ? true : undefined,
  }),
});

function ChatPage() {
  const { prompt, send } = Route.useSearch();
  return <HomePageContent prompt={prompt} send={send} />;
}
