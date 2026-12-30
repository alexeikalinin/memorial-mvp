import React, { useState } from "react";
import { router } from "expo-router";
import { Text, View } from "react-native";
import type { MobileApi } from "../api/client";
import {
  relationships,
  roles,
  type KinRequest,
  type KinRole,
} from "../utils/kin";
import { styles as s } from "../theme";
import { Button, ErrorText, message } from "./UI";
import { Choices, RolePicker } from "./KinSearch";

const statusText = {
  pending: "Ждёт решения",
  accepted: "Рассмотрена",
  rejected: "Отклонена",
  cancelled: "Отменена",
};
export function KinRequestCard({
  api,
  row,
  accessible,
  pending,
  reload,
}: {
  api: MobileApi;
  row: KinRequest;
  accessible: Set<number>;
  pending: Set<number>;
  reload: () => void;
}) {
  const other = row.incoming ? row.source : row.target;
  const canOpen = row.can_open ?? (!!other && accessible.has(other.id));
  const awaiting = row.awaiting_access ?? (!!other && pending.has(other.id));
  const [link, setLink] = useState(false),
    [role, setRole] = useState<KinRole>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [confirm, setConfirm] = useState<"block" | "unlink" | null>(null);
  async function submit(task: () => Promise<unknown>) {
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      await task();
      reload();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={s.card}>
      <Text style={s.small}>{statusText[row.status]}</Text>
      <Text style={s.h2}>{row.target.name}</Text>
      {row.incoming && <Text style={s.text}>Отправитель — {row.sender}</Text>}
      {row.source && row.relationship_type && (
        <Text style={s.text}>
          {row.target.name} —{" "}
          {relationships[row.relationship_type].toLowerCase()} для страницы «
          {row.source.name}».
        </Text>
      )}
      {!!row.message && <Text style={s.subtitle}>«{row.message}»</Text>}
      {row.status === "pending" ? (
        <>
          {row.role && (
            <Text style={s.text}>Запрошен доступ · {roles[row.role]}</Text>
          )}
          {row.incoming ? (
            <>
              {row.relationship_type && (
                <Choices
                  label="Подтвердить родство?"
                  value={link ? 1 : 0}
                  options={[
                    [0, "Нет"],
                    [1, "Да"],
                  ]}
                  disabled={busy}
                  onSelect={(id) => setLink(id === 1)}
                />
              )}
              {row.role && (
                <RolePicker
                  value={role}
                  onSelect={setRole}
                  editor={row.role === "editor"}
                  disabled={busy}
                />
              )}
              <Text style={s.small}>
                Родство не даёт доступа к материалам. Невыбранные пункты будут
                отклонены.
              </Text>
              <Button
                label="Подтвердить выбранное"
                busy={busy}
                disabled={!link && !role}
                onPress={() =>
                  void submit(() => api.kinRespond(row.id, link, role))
                }
              />
              <Button
                secondary
                label="Отклонить заявку"
                disabled={busy}
                onPress={() =>
                  void submit(() => api.kinRespond(row.id, false, null))
                }
              />
              <Button
                secondary
                label="Заблокировать отправителя"
                disabled={busy}
                onPress={() => setConfirm("block")}
              />
            </>
          ) : (
            <Button
              secondary
              label="Отменить заявку"
              busy={busy}
              onPress={() => void submit(() => api.kinCancel(row.id))}
            />
          )}
        </>
      ) : (
        <>
          {row.linked && <Text style={s.text}>Родство подтверждено</Text>}
          {row.linked && awaiting && !canOpen && (
            <Text style={s.small}>Просмотр уже запрошен</Text>
          )}
          {row.granted && (
            <Text style={s.text}>
              При рассмотрении предоставлен доступ · {roles[row.granted]}
            </Text>
          )}
          {row.incoming && row.blocked && (
            <Button
              label="Снять блокировку"
              secondary
              busy={busy}
              onPress={() => void submit(() => api.kinUnblock(row.id))}
            />
          )}
          {!row.incoming && canOpen && (row.granted || row.linked) && (
            <Button
              label="Открыть страницу"
              secondary
              onPress={() => router.push(`/m/${row.target.id}`)}
            />
          )}
          {row.linked && other && !canOpen && !awaiting && (
            <Button
              label="Запросить просмотр"
              secondary
              disabled={busy}
              onPress={() =>
                void submit(() =>
                  api.kinPropose({
                    source_id: null,
                    target_id: other.id,
                    relationship_type: null,
                    role: "viewer",
                    message: "",
                  }),
                )
              }
            />
          )}
          {row.linked && (
            <Button
              label="Разорвать связь"
              secondary
              disabled={busy}
              onPress={() => setConfirm("unlink")}
            />
          )}
        </>
      )}
      {confirm && (
        <>
          <Text style={s.text}>
            {confirm === "unlink"
              ? "Убрать связь из обоих деревьев? Права доступа меняются отдельно в управлении страницей."
              : "Отклонить заявку и заблокировать новые обращения?"}
          </Text>
          <Button
            label="Подтвердить"
            busy={busy}
            onPress={() =>
              void submit(() =>
                confirm === "unlink"
                  ? api.kinCancel(row.id)
                  : api.kinRespond(row.id, false, null, true),
              )
            }
          />
          <Button
            label="Отмена"
            secondary
            disabled={busy}
            onPress={() => setConfirm(null)}
          />
        </>
      )}
      <ErrorText error={error} />
    </View>
  );
}
