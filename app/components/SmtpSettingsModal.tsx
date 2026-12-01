"use client";

import React, { useState } from "react";
import { X, Server, Save } from "lucide-react";
import { SmtpConfig } from "../types/mail";

interface SmtpSettingsModalProps {
  config: SmtpConfig;
  onSave: (updated: SmtpConfig) => void;
  onClose: () => void;
}

export default function SmtpSettingsModal({
  config,
  onSave,
  onClose,
}: SmtpSettingsModalProps) {
  const [form, setForm] = useState<SmtpConfig>(config);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSave({
      ...form,
      connected: Boolean(form.host.trim()),
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[1px] flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-[#dadce0] w-full max-w-xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-[#f6f8fc] border-b border-[#e1e3e1] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#e8f0fe] text-[#1a73e8] flex items-center justify-center">
              <Server className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-[#1f1f1f]">
                SMTP Server Settings
              </h2>
              <p className="text-xs text-[#5f6368]">
                Configure outbound business mail relay & domain
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full hover:bg-[#e1e5ea] text-[#444746] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-[#444746] mb-1">
                SMTP Host
              </label>
              <input
                type="text"
                value={form.host}
                placeholder="smtp.yourdomain.com"
                onChange={(e) => setForm({ ...form, host: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#dadce0] focus:border-[#1a73e8] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#444746] mb-1">
                Port
              </label>
              <input
                type="number"
                value={form.port}
                onChange={(e) =>
                  setForm({ ...form, port: Number(e.target.value) || 587 })
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#dadce0] focus:border-[#1a73e8] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#444746] mb-1">
                Security Protocol
              </label>
              <select
                value={form.security}
                onChange={(e) =>
                  setForm({
                    ...form,
                    security: e.target.value as SmtpConfig["security"],
                  })
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#dadce0] bg-white focus:border-[#1a73e8] focus:outline-none"
              >
                <option value="STARTTLS">STARTTLS (587)</option>
                <option value="SSL/TLS">SSL/TLS (465)</option>
                <option value="NONE">None</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-[#444746] mb-1">
                Sender Domain
              </label>
              <input
                type="text"
                value={form.senderDomain}
                placeholder="yourdomain.com"
                onChange={(e) =>
                  setForm({ ...form, senderDomain: e.target.value })
                }
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#dadce0] focus:border-[#1a73e8] focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-[#444746] mb-1">
                SMTP Username
              </label>
              <input
                type="text"
                value={form.username}
                placeholder="mail@yourdomain.com"
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#dadce0] focus:border-[#1a73e8] focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#444746] mb-1">
                SMTP Password
              </label>
              <input
                type="password"
                value={form.password}
                placeholder="••••••••••••"
                onChange={(e) => setForm({ ...form, password: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#dadce0] focus:border-[#1a73e8] focus:outline-none"
              />
            </div>
          </div>

          {/* Actions */}
          <div className="pt-2 flex items-center justify-end gap-2 border-t border-[#f1f3f4]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-full text-xs font-medium text-[#444746] hover:bg-[#f1f3f4] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-full bg-[#0b57d0] hover:bg-[#0842a0] text-white text-xs font-medium cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>Save Settings</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
