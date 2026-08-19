import { useAuth } from "@/contexts/AuthContext";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { getStaffProfile, getStaffSchool, getStaffPermissions, getPermissionClassNames, getPermissionStudentNames, updateStaffProfile, updateUserAvatar } from "@/services/staffQueries";
import { supabase } from "@/integrations/supabase/client";
import StateWrapper from "@/components/StateWrapper";
import SectionHeader from "@/components/staff/SectionHeader";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Camera, Pencil, Trash2, Save, Loader2, Eye, MessageSquare, FileText, School, BookOpen, User } from "lucide-react";
import { useState, useRef } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

const staffTypeLabels: Record<string, string> = {
  coordinator: "Coordenador(a)",
  pedagogue: "Pedagogo(a)",
  psychologist: "Psicólogo(a)",
  secretary: "Secretário(a)",
  other: "Funcionário(a)",
};

export default function StaffProfilePage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [editing, setEditing] = useState(false);
  const [bio, setBio] = useState("");
  const [phone, setPhone] = useState("");
  const [uploading, setUploading] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  const { data: profile, isLoading, error } = useQuery({
    queryKey: ["staff-profile", user?.id],
    queryFn: () => getStaffProfile(user!.id),
    enabled: !!user,
  });

  // Set initial form values when profile loads
  const staffProfile = (profile as any)?.staff_profiles?.[0];
  if (profile && !editing && bio === "" && phone === "") {
    if (staffProfile?.bio) setBio(staffProfile.bio);
    if (staffProfile?.phone) setPhone(staffProfile.phone);
  }

  const { data: school } = useQuery({
    queryKey: ["staff-school", profile?.school_id],
    queryFn: () => getStaffSchool(profile!.school_id),
    enabled: !!profile?.school_id,
  });

  const { data: permissions } = useQuery({
    queryKey: ["staff-permissions", user?.id],
    queryFn: () => getStaffPermissions(user!.id),
    enabled: !!user,
  });

  const classIds = permissions?.filter((p) => p.scope === "class" && p.class_id).map((p) => p.class_id!) ?? [];
  const studentIds = permissions?.filter((p) => p.scope === "student" && p.student_id).map((p) => p.student_id!) ?? [];

  const { data: permClasses } = useQuery({
    queryKey: ["perm-classes", classIds],
    queryFn: () => getPermissionClassNames(classIds),
    enabled: classIds.length > 0,
  });

  const { data: permStudents } = useQuery({
    queryKey: ["perm-students", studentIds],
    queryFn: () => getPermissionStudentNames(studentIds),
    enabled: studentIds.length > 0,
  });

  const saveMutation = useMutation({
    mutationFn: () => updateStaffProfile(user!.id, { bio, phone }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["staff-profile"] });
      setEditing(false);
      toast.success("Perfil atualizado");
    },
    onError: () => toast.error("Erro ao salvar perfil"),
  });

  const handlePhotoUpload = async (file: File) => {
    if (!user) return;
    setUploading(true);
    try {
      const ext = file.name.split(".").pop() ?? "jpg";
      const path = `${user.id}/avatar.${ext}`;

      // Delete old file if exists
      await supabase.storage.from("staff-avatars").remove([path]);

      const { error: uploadErr } = await supabase.storage
        .from("staff-avatars")
        .upload(path, file, { upsert: true, contentType: file.type });

      if (uploadErr) throw uploadErr;

      const { data: urlData } = supabase.storage.from("staff-avatars").getPublicUrl(path);
      const avatarUrl = `${urlData.publicUrl}?t=${Date.now()}`;

      await updateUserAvatar(user.id, avatarUrl);
      queryClient.invalidateQueries({ queryKey: ["staff-profile"] });
      setPreviewUrl(null);
      toast.success("Foto atualizada");
    } catch (err: any) {
      toast.error("Erro ao enviar foto: " + (err.message ?? "tente novamente"));
    } finally {
      setUploading(false);
    }
  };

  const handleRemovePhoto = async () => {
    if (!user) return;
    setUploading(true);
    try {
      const { data: files } = await supabase.storage.from("staff-avatars").list(user.id);
      if (files && files.length > 0) {
        await supabase.storage.from("staff-avatars").remove(files.map((f) => `${user.id}/${f.name}`));
      }
      await updateUserAvatar(user.id, null);
      queryClient.invalidateQueries({ queryKey: ["staff-profile"] });
      toast.success("Foto removida");
    } catch {
      toast.error("Erro ao remover foto");
    } finally {
      setUploading(false);
    }
  };

  const onFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      toast.error("Formato não suportado. Use JPG, PNG ou WebP.");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Arquivo muito grande. Máximo 5MB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setPreviewUrl(reader.result as string);
    reader.readAsDataURL(file);
    handlePhotoUpload(file);
  };

  const initials = profile?.name?.split(" ").map((n: string) => n[0]).join("").slice(0, 2).toUpperCase() ?? "?";
  const staffType = staffProfile?.staff_type ?? "other";
  const hasSchoolScope = permissions?.some((p) => p.scope === "school");

  const capabilities = [
    {
      icon: Eye,
      label: "Dashboards",
      description: "Ver indicadores da escola",
      enabled: permissions?.some((p) => p.can_view_dashboards) ?? false,
    },
    {
      icon: FileText,
      label: "Notas",
      description: "Acessar correções e provas",
      enabled: permissions?.some((p) => p.can_view_notes) ?? false,
    },
    {
      icon: MessageSquare,
      label: "Mensagens",
      description: "Enviar comunicados",
      enabled: permissions?.some((p) => p.can_message) ?? false,
    },
  ];

  return (
    <div className="mx-auto max-w-[1200px]">
      <StateWrapper loading={isLoading} error={error ? "Erro ao carregar perfil." : null}>
        <div className="staff-reveal grid grid-cols-1 lg:grid-cols-12 gap-10" style={{ animationDelay: "0ms" }}>
          {/* COLUNA ESQUERDA — ID Card editorial */}
          <aside className="lg:col-span-4 lg:sticky lg:top-6 lg:self-start space-y-6">
            <SectionHeader number="00" eyebrow="PERFIL" title={profile?.name ?? "—"} />

            <div className="relative inline-block">
              <Avatar className="h-32 w-32 ring-1 ring-foreground/10 ring-offset-4 ring-offset-background">
                <AvatarImage src={previewUrl ?? profile?.avatar_url ?? undefined} />
                <AvatarFallback className="bg-primary/10 text-primary text-3xl font-display font-bold">
                  {initials}
                </AvatarFallback>
              </Avatar>
              {uploading && (
                <div className="absolute inset-0 flex items-center justify-center bg-background/60 rounded-full">
                  <Loader2 className="h-6 w-6 animate-spin text-primary" />
                </div>
              )}
            </div>

            <div className="space-y-1">
              <p className="font-sans italic text-sm text-muted-foreground">
                {staffTypeLabels[staffType]}
              </p>
              {school && (
                <p className="staff-editorial-eyebrow">{school.name}</p>
              )}
            </div>

            <div className="staff-rule" />

            <div className="flex flex-wrap gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={onFileSelect}
              />
              <Button variant="outline" size="sm" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
                <Camera className="h-3.5 w-3.5 mr-1.5" /> Alterar foto
              </Button>
              {profile?.avatar_url && (
                <Button variant="ghost" size="sm" onClick={handleRemovePhoto} disabled={uploading}>
                  <Trash2 className="h-3.5 w-3.5 mr-1.5" /> Remover
                </Button>
              )}
            </div>
          </aside>

          {/* COLUNA DIREITA — conteúdo */}
          <div className="lg:col-span-8 space-y-12">
            {/* 01 — INFORMAÇÕES */}
            <section className="space-y-6">
              <div className="flex items-end justify-between gap-4">
                <SectionHeader
                  number="01"
                  eyebrow="INFORMAÇÕES"
                  title="Dados de contato"
                  className="flex-1"
                />
                <Button
                  variant={editing ? "default" : "outline"}
                  size="sm"
                  onClick={() => {
                    if (editing) saveMutation.mutate();
                    else setEditing(true);
                  }}
                  disabled={saveMutation.isPending}
                  className="shrink-0"
                >
                  {editing ? (
                    saveMutation.isPending ? (
                      <><Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" /> Salvando</>
                    ) : (
                      <><Save className="h-3.5 w-3.5 mr-1.5" /> Salvar</>
                    )
                  ) : (
                    <><Pencil className="h-3.5 w-3.5 mr-1.5" /> Editar</>
                  )}
                </Button>
              </div>

              <div className="space-y-5">
                <FieldRow label="Email">
                  <Input value={profile?.email ?? ""} disabled className="bg-muted/40" />
                </FieldRow>
                <FieldRow label="Telefone">
                  <Input
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    disabled={!editing}
                    placeholder="(00) 00000-0000"
                  />
                </FieldRow>
                <FieldRow label="Bio / Observações">
                  <Textarea
                    value={bio}
                    onChange={(e) => setBio(e.target.value)}
                    disabled={!editing}
                    placeholder="Breve descrição sobre você..."
                    rows={3}
                  />
                </FieldRow>
              </div>
            </section>

            {/* 02 — ACESSO */}
            <section className="space-y-6">
              <SectionHeader
                number="02"
                eyebrow="ACESSO"
                title="Permissões e escopo"
                kicker="O que você consegue ver e fazer dentro do sistema."
              />

              {/* Escopo */}
              <div>
                <p className="font-display text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground mb-3">
                  Escopo de visibilidade
                </p>
                <ScopeCard
                  scope={hasSchoolScope ? "school" : classIds.length > 0 ? "class" : studentIds.length > 0 ? "student" : "none"}
                  schoolName={school?.name}
                  classes={permClasses?.map((c) => `${c.name} (${c.year})`)}
                  students={permStudents?.map((s) => s.name)}
                />
              </div>

              {/* Capacidades */}
              <div>
                <p className="font-display text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground mb-3">
                  Capacidades habilitadas
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {capabilities.map((cap) => (
                    <CapabilityTile key={cap.label} {...cap} />
                  ))}
                </div>
              </div>
            </section>
          </div>
        </div>
      </StateWrapper>
    </div>
  );
}

function FieldRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="font-display text-[10px] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
        {label}
      </label>
      <div className="mt-1.5">{children}</div>
    </div>
  );
}

function ScopeCard({
  scope,
  schoolName,
  classes,
  students,
}: {
  scope: "school" | "class" | "student" | "none";
  schoolName?: string;
  classes?: string[];
  students?: string[];
}) {
  if (scope === "school") {
    return (
      <div className="elevated-card p-5 flex items-start gap-4 border-l-2 border-l-primary">
        <School className="h-6 w-6 text-primary shrink-0 mt-0.5" />
        <div>
          <p className="font-display text-sm font-semibold text-foreground">Escola inteira</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            Acesso a todos os dados de {schoolName ?? "sua escola"}
          </p>
        </div>
      </div>
    );
  }
  if (scope === "class" && classes && classes.length > 0) {
    return (
      <div className="elevated-card p-5 border-l-2 border-l-primary">
        <div className="flex items-start gap-4">
          <BookOpen className="h-6 w-6 text-primary shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="font-display text-sm font-semibold text-foreground">
              Turmas específicas <span className="text-muted-foreground font-medium">· {classes.length}</span>
            </p>
            <p className="text-xs text-muted-foreground mt-0.5 mb-3">
              Acesso restrito às turmas listadas abaixo
            </p>
            <div className="flex flex-wrap gap-1.5">
              {classes.map((name) => (
                <span
                  key={name}
                  className="text-[11px] font-medium text-foreground bg-muted/60 px-2 py-1 rounded-sm border border-border"
                >
                  {name}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }
  if (scope === "student" && students && students.length > 0) {
    return (
      <div className="elevated-card p-5 border-l-2 border-l-primary">
        <div className="flex items-start gap-4">
          <User className="h-6 w-6 text-primary shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="font-display text-sm font-semibold text-foreground">
              Alunos específicos <span className="text-muted-foreground font-medium">· {students.length}</span>
            </p>
            <p className="text-xs text-muted-foreground mt-0.5 mb-3">
              Acesso restrito aos alunos listados abaixo
            </p>
            <div className="flex flex-wrap gap-1.5">
              {students.map((name) => (
                <span
                  key={name}
                  className="text-[11px] font-medium text-foreground bg-muted/60 px-2 py-1 rounded-sm border border-border"
                >
                  {name}
                </span>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="elevated-card p-5 border-l-2 border-l-muted-foreground/30">
      <p className="text-sm text-muted-foreground italic">Nenhuma permissão configurada.</p>
    </div>
  );
}

function CapabilityTile({
  icon: Icon,
  label,
  description,
  enabled,
}: {
  icon: typeof Eye;
  label: string;
  description: string;
  enabled: boolean;
}) {
  return (
    <div
      className={cn(
        "elevated-card p-4 transition-all duration-200",
        enabled ? "border-l-2 border-l-success" : "opacity-50"
      )}
    >
      <Icon className={cn("h-5 w-5 mb-3", enabled ? "text-success" : "text-muted-foreground")} />
      <p className="font-display text-sm font-semibold text-foreground">{label}</p>
      <p className="text-[11px] text-muted-foreground mt-0.5 leading-snug">{description}</p>
    </div>
  );
}
