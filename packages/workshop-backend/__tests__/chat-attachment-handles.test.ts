import { describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import { runInDurableObject } from "cloudflare:test";
import { makeChatAttachmentHandle } from "../src/chat-attachment-content";
import type { OverseerDurableObject } from "../src/overseer";
import type { UserDurableObject } from "../src/user";

declare module "cloudflare:workers" {
  interface ProvidedEnv {
    TEST_OVERSEER: DurableObjectNamespace<OverseerDurableObject>;
    TEST_USER: DurableObjectNamespace<UserDurableObject>;
  }
}

// The handles `env.CHAT_FILES.list()` hands the agent, and the Overseer opening them for the
// `ChatAttachmentContent` entrypoint.

type Impl = OverseerDurableObject["impl"];
const USER = { type: "user" as const, id: "test-user", name: "Test" };

async function inKernel(test: (impl: Impl) => Promise<void>): Promise<void> {
  await runInDurableObject(env.TEST_OVERSEER.getByName(crypto.randomUUID()),
      instance => test(instance.impl));
}

// A chat whose first message commits `bytes` as an attachment named data.bin.
async function chatWith(impl: Impl, bytes: Uint8Array): Promise<number> {
  let oid = impl.gitCache.writeBlob(bytes).oid;
  return await impl.newChat(env.TEST_USER.getByName(crypto.randomUUID()), { profile: USER },
      "Here is a file", "auto", { attachments: [{ oid, name: "data.bin", mimeType: "application/octet-stream" }] });
}

async function chatFiles(impl: Impl, chatId: number) {
  return await impl.startGatekeeperSession({ type: "attachments" }, { from: "agent", chatId }) as unknown as {
    list(): Promise<Array<{ id: string; name: string | null; mime: string; size: number; handle: string }>>;
  };
}

describe("chat attachment handles", () => {
  it("lists a handle for a committed attachment", () => inKernel(async impl => {
    let chatId = await chatWith(impl, Uint8Array.of(1, 2, 3));
    let [entry] = await (await chatFiles(impl, chatId)).list();
    expect(entry).toMatchObject({ name: "data.bin", mime: "application/octet-stream", size: 3 });
    expect(entry.handle).toBe(makeChatAttachmentHandle(
        { overseerId: impl.ctx.id.toString(), chatId, fileId: entry.id }));
  }));

  it("streams exactly the uploaded bytes", () => inKernel(async impl => {
    let bytes = new Uint8Array(3 * 1024 * 1024).map((_, i) => (i * 31 + (i >> 16)) & 0xff);
    let chatId = await chatWith(impl, bytes);
    let [entry] = await (await chatFiles(impl, chatId)).list();
    let opened = await impl.openChatAttachmentByHandle(entry.handle);
    expect(opened).toMatchObject({ size: bytes.length, mime: "application/octet-stream" });
    let read = new Uint8Array(await new Response(opened.stream).arrayBuffer());
    // `toEqual` on multi-megabyte arrays exhausts the isolate's memory, so compare by hand.
    expect(read.length).toBe(bytes.length);
    expect(read.findIndex((byte, i) => byte !== bytes[i])).toBe(-1);
  }));

  it("rejects a handle for a file the chat does not hold", () => inKernel(async impl => {
    let chatId = await chatWith(impl, Uint8Array.of(1));
    let handle = makeChatAttachmentHandle(
        { overseerId: impl.ctx.id.toString(), chatId, fileId: crypto.randomUUID() });
    await expect(impl.openChatAttachmentByHandle(handle)).rejects.toThrow("Chat attachment not found.");
  }));
});
