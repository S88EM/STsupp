"use client";

import React, { useState } from "react";
import { Paperclip, Film, FileText, Trash2 } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { canDeleteAttachment } from "@/lib/utils";

interface AttachmentItem {
  id: string;
  fileUrl: string;
  fileName: string;
  mimeType?: string;
  uploaderId?: string | null;
}

interface IssueAttachmentsCardProps {
  attachments: AttachmentItem[] | undefined;
  uploadingFile: boolean;
  onUploadFile: (file: File) => void;
  onDeleteAttachment?: (attachmentId: string) => void | Promise<void>;
  currentUser?: { id?: string; role?: string } | null;
}

export function IssueAttachmentsCard({
  attachments,
  uploadingFile,
  onUploadFile,
  onDeleteAttachment,
  currentUser,
}: IssueAttachmentsCardProps) {
  const { dict, locale } = useI18n();
  const [isDragging, setIsDragging] = useState(false);

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      onUploadFile(e.dataTransfer.files[0]);
    }
  };

  return (
    <div className="rounded-xl border border-border bg-card/60 p-4 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-xs font-bold text-foreground uppercase tracking-wider flex items-center gap-2">
          <Paperclip className="w-3.5 h-3.5 text-primary" />
          <span>{dict.issue.attachments} ({attachments?.length || 0})</span>
        </h3>
      </div>

      {/* Dropzone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={handleDrop}
        className={`border-2 border-dashed rounded-xl p-4 text-center transition-colors cursor-pointer ${
          isDragging
            ? "border-primary bg-primary/10"
            : "border-border/80 hover:border-primary/60 bg-secondary/10"
        }`}
      >
        <input
          type="file"
          id="file-upload-input"
          className="hidden"
          onChange={(e) => {
            if (e.target.files && e.target.files[0]) {
              onUploadFile(e.target.files[0]);
              e.target.value = "";
            }
          }}
        />
        <label
          htmlFor="file-upload-input"
          className="cursor-pointer flex flex-col items-center justify-center gap-1.5"
        >
          <Paperclip className="w-5 h-5 text-muted-foreground" />
          <span className="text-xs font-medium text-foreground">
            {uploadingFile ? dict.issue.uploadingFile : dict.issue.dropAttachments}
          </span>
          <span className="text-[10px] text-muted-foreground">
            {dict.issue.attachmentsFormatHint}
          </span>
        </label>
      </div>

      {/* Attachments list */}
      {attachments && attachments.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
          {attachments.map((att) => {
            const isImage =
              att.mimeType?.startsWith("image/") ||
              /\.(png|jpe?g|gif|webp|avif|bmp)$/i.test(att.fileUrl);
            const isVideo = att.mimeType?.startsWith("video/");
            const canDelete = Boolean(
              onDeleteAttachment && canDeleteAttachment(currentUser, att)
            );

            return (
              <div
                key={att.id}
                className="relative group p-2 rounded-lg bg-secondary/30 border border-border/80 hover:border-primary/50 transition-all overflow-hidden"
              >
                {canDelete && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      const msg =
                        locale === "en"
                          ? `Delete attachment "${att.fileName}"?`
                          : `Видалити файл «${att.fileName}»?`;
                      if (confirm(msg)) {
                        onDeleteAttachment?.(att.id);
                      }
                    }}
                    title={locale === "en" ? "Delete file" : "Видалити файл"}
                    className="absolute top-3 right-3 z-10 p-1 rounded-md bg-background/85 hover:bg-destructive text-muted-foreground hover:text-destructive-foreground border border-border/80 shadow-sm opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition-all cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}

                <a
                  href={att.fileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex flex-col gap-1.5"
                >
                  <div className="h-20 w-full rounded bg-secondary flex items-center justify-center overflow-hidden">
                    {isImage ? (
                      <img
                        src={att.fileUrl}
                        alt={att.fileName}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                      />
                    ) : isVideo ? (
                      <Film className="w-6 h-6 text-primary" />
                    ) : (
                      <FileText className="w-6 h-6 text-muted-foreground" />
                    )}
                  </div>
                  <span className="text-[11px] font-medium text-foreground truncate block">
                    {att.fileName}
                  </span>
                </a>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
