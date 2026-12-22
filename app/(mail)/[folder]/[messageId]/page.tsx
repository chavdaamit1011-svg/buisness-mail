import React, { Suspense } from "react";
import { notFound } from "next/navigation";
import { FolderId } from "../../../types/mail";

const VALID_FOLDERS: FolderId[] = [
  "all-inboxes",
  "inbox",
  "starred",
  "snoozed",
  "sent",
  "drafts",
  "important",
  "scheduled",
  "archive",
  "all",
  "spam",
  "trash",
];

async function MessageRouteValidator({
  params,
}: {
  params: Promise<{ folder: string; messageId: string }>;
}) {
  const { folder, messageId } = await params;
  if (!VALID_FOLDERS.includes(folder as FolderId) || !messageId) {
    notFound();
  }
  return null;
}

export default function FolderMessagePage({
  params,
}: {
  params: Promise<{ folder: string; messageId: string }>;
}) {
  return (
    <Suspense fallback={null}>
      <MessageRouteValidator params={params} />
    </Suspense>
  );
}
