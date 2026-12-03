import { createFileRoute } from "@tanstack/react-router";
import { homePromptFromSearch } from "../homePrompt";
import { HomePageContent } from "./index";

/**
 * A new chat: the Home composer on its own route, for a shell app whose own home replaces the
 * Workshop Home (the shell layout opens it in its side panel).
 */
export const Route = createFileRoute("/chat")({
  component: ChatPage,
  validateSearch: (search: Record<string, unknown>): { prompt?: string } => ({
    prompt: homePromptFromSearch(search.prompt),
  }),
});

function ChatPage() {
  return <HomePageContent prompt={Route.useSearch().prompt} />;
}
