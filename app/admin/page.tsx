"use client";

import { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/providers/auth-provider";
import { SecurityCenter } from "@/components/admin/security-center";
import { toast } from "sonner";
import * as XLSX from "xlsx";
import { saveAs } from "file-saver";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

// Shadcn UI Components
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";

// Icons
import {
  Users,
  GraduationCap,
  BookOpen,
  Shield,
  Plus,
  Pencil,
  Trash2,
  Download,
  RefreshCw,
  Loader2,
  Search,
  Eye,
  CheckCircle,
  AlertCircle,
  UserPlus,
  LogOut,
  MoreHorizontal,
  FileSpreadsheet,
  FileText,
  ChevronDown,
  ShieldAlert,
} from "lucide-react";

type TabType = "users" | "teachers" | "students" | "progress" | "security";

interface UserData {
  id: string;
  username: string;
  email: string | null;
  role: string;
  teacher_id: string | null;
  teacher_name?: string;
  is_active: boolean;
  created_at: string;
}

interface ProgressData {
  id: string;
  user_id: string;
  student_name?: string;
  xp: number;
  hearts: number;
  points: number;
  streak: number;
  hijaiyah_completed: number;
  stories_completed: number;
  hadith_completed: number;
  iqro_completed: number;
}

export default function AdminPage() {
  const router = useRouter();
  const { session, profile, isLoading: authLoading, signOut } = useAuth();

  const [activeTab, setActiveTab] = useState<TabType>("users");
  const [users, setUsers] = useState<UserData[]>([]);
  const [teachers, setTeachers] = useState<UserData[]>([]);
  const [progress, setProgress] = useState<ProgressData[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  // Modal states
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [selectedUser, setSelectedUser] = useState<UserData | null>(null);

  // Operation loading states
  const [isCreating, setIsCreating] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  // Form states
  const [formData, setFormData] = useState({
    username: "",
    name: "",
    email: "",
    password: "",
    role: "student" as "student" | "teacher" | "superadmin",
    teacher_id: "",
    is_active: true,
  });

  // Fetch all data via RBAC/ABAC-enforced server API
  const fetchData = useCallback(
    async (showRefreshToast = false) => {
      if (!profile || profile.role !== "superadmin") return;

      if (showRefreshToast) {
        setIsRefreshing(true);
      } else {
        setIsLoading(true);
      }

      try {
        const res = await fetch("/api/admin/users", { cache: "no-store" });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || "Gagal memuat data");
        }

        const loadedUsers = (data.users || []) as UserData[];
        const loadedProgress = (data.progress || []) as ProgressData[];

        setUsers(loadedUsers);
        setTeachers(loadedUsers.filter((u) => u.role === "teacher"));
        setProgress(loadedProgress);

        if (showRefreshToast) {
          toast.success("Data berhasil diperbarui");
        }
      } catch (error) {
        console.error("Error fetching data:", error);
        toast.error("Gagal memuat data");
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [profile]
  );

  // Check authorization
  useEffect(() => {
    if (!authLoading && !session) {
      router.push("/login");
    }
  }, [session, authLoading, router]);

  // Fetch data when profile is ready
  useEffect(() => {
    if (profile?.role === "superadmin") {
      fetchData();
    }
  }, [profile, fetchData]);

  // Create user via server API (scrypt password hashing + RBAC/ABAC + Audit Trail)
  const handleCreateUser = async () => {
    if (!formData.username || !formData.password) {
      toast.error("Username dan password wajib diisi");
      return;
    }

    if (formData.password.length < 4) {
      toast.error("Password minimal 4 karakter");
      return;
    }

    setIsCreating(true);

    try {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: formData.username,
          password: formData.password,
          email: formData.email || null,
          role: formData.role,
          teacher_id: formData.teacher_id || null,
          is_active: formData.is_active,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Gagal membuat user");
      }

      toast.success(`User ${formData.username} berhasil dibuat!`);
      setShowCreateModal(false);
      resetForm();
      await fetchData();
    } catch (error: unknown) {
      const errorMessage =
        error instanceof Error ? error.message : "Gagal membuat user";
      toast.error(errorMessage);
    } finally {
      setIsCreating(false);
    }
  };

  // Update user via server API
  const handleUpdateUser = async () => {
    if (!selectedUser) return;
    setIsUpdating(true);

    try {
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selectedUser.id,
          email: formData.email || null,
          is_active: formData.is_active,
          role: formData.role,
          password: formData.password || "",
          teacher_id: formData.teacher_id || null,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Gagal memperbarui user");
      }

      toast.success(`User ${selectedUser.username} berhasil diperbarui!`);
      setShowEditModal(false);
      setSelectedUser(null);
      resetForm();
      await fetchData();
    } catch (error: unknown) {
      const errorMessage =
        error instanceof Error ? error.message : "Gagal memperbarui user";
      toast.error(errorMessage);
    } finally {
      setIsUpdating(false);
    }
  };

  // Delete user via server API (includes ABAC self-delete guard)
  const handleDeleteUser = async () => {
    if (!selectedUser) return;
    setIsDeleting(true);

    try {
      const res = await fetch(`/api/admin/users?id=${encodeURIComponent(selectedUser.id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Gagal menghapus user");
      }

      toast.success(`User ${selectedUser.username} berhasil dihapus!`);
      setShowDeleteModal(false);
      setSelectedUser(null);
      await fetchData();
    } catch (error: unknown) {
      const errorMessage =
        error instanceof Error ? error.message : "Gagal menghapus user";
      toast.error(errorMessage);
    } finally {
      setIsDeleting(false);
    }
  };

  const resetForm = () => {
    setFormData({
      username: "",
      name: "",
      email: "",
      password: "",
      role: "student",
      teacher_id: "",
      is_active: true,
    });
  };

  const openEditModal = (user: UserData) => {
    setSelectedUser(user);
    setFormData({
      username: user.username,
      name: "", // Not used anymore since name = password
      email: user.email || "",
      password: "", // Don't show current password
      role: user.role as "student" | "teacher" | "superadmin",
      teacher_id: user.teacher_id || "",
      is_active: user.is_active,
    });
    setShowEditModal(true);
  };

  const openDeleteModal = (user: UserData) => {
    setSelectedUser(user);
    setShowDeleteModal(true);
  };

  // Export functions
  const exportToExcel = () => {
    const dataToExport = activeTab === "progress" ? progress : users;
    const worksheet = XLSX.utils.json_to_sheet(dataToExport);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, activeTab);
    const excelBuffer = XLSX.write(workbook, {
      bookType: "xlsx",
      type: "array",
    });
    const blob = new Blob([excelBuffer], { type: "application/octet-stream" });
    saveAs(
      blob,
      `alifbaba_${activeTab}_${new Date().toISOString().split("T")[0]}.xlsx`
    );
    fetch("/api/audit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "ADMIN_REPORT_EXPORT_EXCEL",
        resourceType: "report",
        details: { tab: activeTab, count: dataToExport.length },
      }),
    }).catch(() => {});
    toast.success("Data berhasil diexport ke Excel");
  };

  const exportToPDF = () => {
    const doc = new jsPDF();
    doc.setFontSize(18);
    doc.text(
      `AlifBaBa - Data ${
        activeTab.charAt(0).toUpperCase() + activeTab.slice(1)
      }`,
      14,
      22
    );
    doc.setFontSize(10);
    doc.text(`Tanggal: ${new Date().toLocaleDateString("id-ID")}`, 14, 30);

    const dataToExport = activeTab === "progress" ? progress : users;
    const columns =
      activeTab === "progress"
        ? [
            "Nama",
            "XP",
            "Hearts",
            "Streak",
            "Hijaiyah",
            "Stories",
            "Hadith",
            "Iqro",
          ]
        : ["Username", "Nama", "Role", "Guru", "Status"];

    const rows = dataToExport.map((item) => {
      if (activeTab === "progress") {
        const p = item as ProgressData;
        return [
          p.student_name || "",
          p.xp?.toString() || "0",
          p.hearts?.toString() || "0",
          p.streak?.toString() || "0",
          p.hijaiyah_completed?.toString() || "0",
          p.stories_completed?.toString() || "0",
          p.hadith_completed?.toString() || "0",
          p.iqro_completed?.toString() || "0",
        ];
      }
      const u = item as UserData;
      return [
        u.username,
        u.email || "-",
        u.role,
        u.teacher_name || "-",
        u.is_active ? "Aktif" : "Nonaktif",
      ];
    });

    autoTable(doc, {
      head: [columns],
      body: rows,
      startY: 40,
      styles: { fontSize: 8 },
      headStyles: { fillColor: [16, 185, 129] },
    });

    doc.save(
      `alifbaba_${activeTab}_${new Date().toISOString().split("T")[0]}.pdf`
    );
    fetch("/api/audit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "ADMIN_REPORT_EXPORT_PDF",
        resourceType: "report",
        details: { tab: activeTab, count: dataToExport.length },
      }),
    }).catch(() => {});
    toast.success("Data berhasil diexport ke PDF");
  };

  // Filter data
  const filteredUsers = users.filter(
    (u) =>
      u.username?.toLowerCase().includes(searchQuery.toLowerCase()) ||
      u.email?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredTeachers = teachers.filter(
    (t) =>
      t.username?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  const filteredStudents = users
    .filter((u) => u.role === "student")
    .filter(
      (u) =>
        u.username?.toLowerCase().includes(searchQuery.toLowerCase())
    );

  const filteredProgress = progress.filter((p) =>
    p.student_name?.toLowerCase().includes(searchQuery.toLowerCase())
  );

  // Not logged in - redirect to login
  if (!authLoading && !session) {
    router.push("/login");
    return null;
  }

  // Still loading auth - show simple spinner (no blocking verification)
  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gradient-to-b from-slate-50 to-slate-100">
        <Loader2 className="h-8 w-8 animate-spin text-slate-600" />
      </div>
    );
  }

  // Profile not loaded yet
  if (!profile) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gradient-to-b from-slate-50 to-slate-100 gap-4">
        <div className="w-16 h-16 bg-amber-100 rounded-2xl flex items-center justify-center">
          <AlertCircle className="h-8 w-8 text-amber-600" />
        </div>
        <div className="text-center">
          <h2 className="text-xl font-bold text-slate-800 mb-2">
            Gagal Memuat Profil
          </h2>
          <p className="text-slate-600 mb-4">
            Terjadi masalah saat memuat profil Anda. Silakan coba lagi.
          </p>
          <div className="flex gap-2 justify-center">
            <Button variant="outline" onClick={() => window.location.reload()}>
              <RefreshCw className="h-4 w-4 mr-2" />
              Refresh
            </Button>
            <Button onClick={() => signOut()}>Logout</Button>
          </div>
        </div>
      </div>
    );
  }

  // Not superadmin
  if (profile.role !== "superadmin") {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-gradient-to-b from-slate-50 to-slate-100 gap-4">
        <div className="w-16 h-16 bg-red-100 rounded-2xl flex items-center justify-center">
          <AlertCircle className="h-8 w-8 text-red-600" />
        </div>
        <div className="text-center">
          <h2 className="text-xl font-bold text-slate-800 mb-2">
            Akses Ditolak
          </h2>
          <p className="text-slate-600 mb-4">
            Hanya superadmin yang dapat mengakses halaman ini.
          </p>
          <Button onClick={() => router.push("/learn")}>Kembali</Button>
        </div>
      </div>
    );
  }

  const getCurrentData = () => {
    switch (activeTab) {
      case "teachers":
        return filteredTeachers;
      case "students":
        return filteredStudents;
      case "progress":
        return filteredProgress;
      default:
        return filteredUsers;
    }
  };

  return (
    <TooltipProvider>
      <div className="min-h-screen bg-gradient-to-b from-slate-50 to-slate-100">
        {/* Header */}
        <header className="bg-white border-b sticky top-0 z-10 shadow-sm">
          <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
            <div className="flex items-center justify-between h-14 sm:h-16">
              <div className="flex items-center gap-2 sm:gap-3">
                <div className="w-8 h-8 sm:w-10 sm:h-10 bg-gradient-to-br from-slate-700 to-slate-900 rounded-lg sm:rounded-xl flex items-center justify-center shadow-lg">
                  <Shield className="h-4 w-4 sm:h-5 sm:w-5 text-white" />
                </div>
                <div>
                  <h1 className="text-sm sm:text-lg font-bold text-slate-800">
                    Admin Panel
                  </h1>
                  <p className="text-[10px] sm:text-xs text-slate-500 truncate max-w-[120px] sm:max-w-none">
                    {profile?.username}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 sm:gap-2">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 sm:h-10 sm:w-10"
                      onClick={() => fetchData(true)}
                      disabled={isRefreshing}
                    >
                      <RefreshCw
                        className={`h-3.5 w-3.5 sm:h-4 sm:w-4 ${
                          isRefreshing ? "animate-spin" : ""
                        }`}
                      />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>Refresh Data</TooltipContent>
                </Tooltip>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => signOut()}
                  className="text-red-600 hover:text-red-700 hover:bg-red-50 text-xs sm:text-sm h-8 sm:h-9 px-2 sm:px-3"
                >
                  <LogOut className="h-3.5 w-3.5 sm:h-4 sm:w-4 sm:mr-1" />
                  <span className="hidden sm:inline">Keluar</span>
                </Button>
              </div>
            </div>
          </div>
        </header>

        <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          {/* Stats */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <Card className="hover:shadow-md transition-shadow">
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 bg-gradient-to-br from-slate-100 to-slate-200 rounded-xl flex items-center justify-center">
                    <Users className="h-6 w-6 text-slate-600" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-slate-800">
                      {users.length}
                    </p>
                    <p className="text-xs text-slate-500">Total Users</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card className="hover:shadow-md transition-shadow">
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 bg-gradient-to-br from-amber-100 to-amber-200 rounded-xl flex items-center justify-center">
                    <GraduationCap className="h-6 w-6 text-amber-600" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-slate-800">
                      {teachers.length}
                    </p>
                    <p className="text-xs text-slate-500">Pengajar</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card className="hover:shadow-md transition-shadow">
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 bg-gradient-to-br from-emerald-100 to-emerald-200 rounded-xl flex items-center justify-center">
                    <BookOpen className="h-6 w-6 text-emerald-600" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-slate-800">
                      {users.filter((u) => u.role === "student").length}
                    </p>
                    <p className="text-xs text-slate-500">Siswa</p>
                  </div>
                </div>
              </CardContent>
            </Card>
            <Card className="hover:shadow-md transition-shadow">
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div className="w-12 h-12 bg-gradient-to-br from-blue-100 to-blue-200 rounded-xl flex items-center justify-center">
                    <Shield className="h-6 w-6 text-blue-600" />
                  </div>
                  <div>
                    <p className="text-2xl font-bold text-slate-800">
                      {users.filter((u) => u.role === "superadmin").length}
                    </p>
                    <p className="text-xs text-slate-500">Admin</p>
                  </div>
                </div>
              </CardContent>
            </Card>
          </div>

          {/* Main Content */}
          <Card>
            <Tabs
              value={activeTab}
              onValueChange={(v) => setActiveTab(v as TabType)}
            >
              <div className="p-4 pb-0">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <TabsList className="grid grid-cols-5 w-full sm:w-auto">
                    <TabsTrigger value="users" className="gap-1.5">
                      <Users className="h-4 w-4" />
                      <span className="hidden sm:inline">Users</span>
                    </TabsTrigger>
                    <TabsTrigger value="teachers" className="gap-1.5">
                      <GraduationCap className="h-4 w-4" />
                      <span className="hidden sm:inline">Pengajar</span>
                    </TabsTrigger>
                    <TabsTrigger value="students" className="gap-1.5">
                      <BookOpen className="h-4 w-4" />
                      <span className="hidden sm:inline">Siswa</span>
                    </TabsTrigger>
                    <TabsTrigger value="progress" className="gap-1.5">
                      <Eye className="h-4 w-4" />
                      <span className="hidden sm:inline">Progress</span>
                    </TabsTrigger>
                    <TabsTrigger value="security" className="gap-1.5">
                      <ShieldAlert className="h-4 w-4" />
                      <span className="hidden sm:inline">Keamanan & Audit</span>
                    </TabsTrigger>
                  </TabsList>
                </div>
              </div>

              <div className="p-4">
                {activeTab === "security" ? (
                  <SecurityCenter />
                ) : (
                  <>
                {/* Toolbar */}
                <div className="flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between mb-4">
                  <div className="relative flex-1 max-w-md">
                    <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                    <Input
                      type="text"
                      placeholder="Cari nama, username, atau email..."
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      className="pl-10"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="outline"
                          size="icon"
                          onClick={() => fetchData(true)}
                          disabled={isRefreshing}
                        >
                          <RefreshCw
                            className={`h-4 w-4 ${
                              isRefreshing ? "animate-spin" : ""
                            }`}
                          />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Refresh Tabel</TooltipContent>
                    </Tooltip>

                    {activeTab !== "progress" && (
                      <Button
                        size="sm"
                        className="text-xs sm:text-sm h-8 sm:h-9 px-2 sm:px-4"
                        onClick={() => {
                          resetForm();
                          setShowCreateModal(true);
                        }}
                      >
                        <UserPlus className="h-3.5 w-3.5 sm:h-4 sm:w-4 sm:mr-1.5" />
                        <span className="hidden sm:inline">Tambah User</span>
                      </Button>
                    )}

                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="outline" size="sm" className="text-xs sm:text-sm h-8 sm:h-9 px-2 sm:px-4">
                          <Download className="h-3.5 w-3.5 sm:h-4 sm:w-4 sm:mr-1.5" />
                          <span className="hidden sm:inline">Export</span>
                          <ChevronDown className="h-3.5 w-3.5 sm:h-4 sm:w-4 ml-1" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem onClick={exportToExcel}>
                          <FileSpreadsheet className="h-4 w-4 mr-2 text-emerald-600" />
                          Export ke Excel
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={exportToPDF}>
                          <FileText className="h-4 w-4 mr-2 text-red-600" />
                          Export ke PDF
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </div>

                {/* Tables */}
                {isLoading ? (
                  <div className="flex flex-col items-center justify-center py-16 gap-3">
                    <Loader2 className="h-10 w-10 animate-spin text-emerald-600" />
                    <p className="text-sm text-muted-foreground">
                      Memuat data...
                    </p>
                  </div>
                ) : (
                  <>
                    {/* Users, Teachers, Students Table */}
                    <TabsContent value="users" className="m-0">
                      <UsersTable
                        users={filteredUsers}
                        onEdit={openEditModal}
                        onDelete={openDeleteModal}
                      />
                    </TabsContent>
                    <TabsContent value="teachers" className="m-0">
                      <UsersTable
                        users={filteredTeachers}
                        onEdit={openEditModal}
                        onDelete={openDeleteModal}
                      />
                    </TabsContent>
                    <TabsContent value="students" className="m-0">
                      <UsersTable
                        users={filteredStudents}
                        onEdit={openEditModal}
                        onDelete={openDeleteModal}
                      />
                    </TabsContent>
                    <TabsContent value="progress" className="m-0">
                      <ProgressTable progress={filteredProgress} />
                    </TabsContent>
                  </>
                )}

                {/* Footer */}
                <div className="mt-4 pt-4 border-t text-sm text-muted-foreground">
                  Menampilkan {getCurrentData().length} data
                </div>
                  </>
                )}
              </div>
            </Tabs>
          </Card>
        </main>

        {/* Create Modal */}
        <Dialog open={showCreateModal} onOpenChange={setShowCreateModal}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <UserPlus className="h-5 w-5 text-emerald-600" />
                Tambah User Baru
              </DialogTitle>
              <DialogDescription>
                Isi form berikut untuk menambah user baru ke sistem.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="role">Role</Label>
                <Select
                  value={formData.role}
                  onValueChange={(v) =>
                    setFormData({
                      ...formData,
                      role: v as "student" | "teacher" | "superadmin",
                    })
                  }
                  disabled={isCreating}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Pilih role" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="student">👦 Siswa</SelectItem>
                    <SelectItem value="teacher">👨‍🏫 Pengajar</SelectItem>
                    <SelectItem value="superadmin">👑 Superadmin</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="username">Username</Label>
                <Input
                  id="username"
                  type="text"
                  value={formData.username}
                  onChange={(e) =>
                    setFormData({ ...formData, username: e.target.value })
                  }
                  placeholder="Username untuk login"
                  disabled={isCreating}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="password">Password</Label>
                <Input
                  id="password"
                  type="password"
                  value={formData.password}
                  onChange={(e) =>
                    setFormData({ ...formData, password: e.target.value })
                  }
                  placeholder="Minimal 4 karakter"
                  disabled={isCreating}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="email">Email (Opsional)</Label>
                <Input
                  id="email"
                  type="email"
                  value={formData.email}
                  onChange={(e) =>
                    setFormData({ ...formData, email: e.target.value })
                  }
                  placeholder="email@gmail.com"
                  disabled={isCreating}
                />
              </div>
              {formData.role === "student" && (
                <div className="space-y-2">
                  <Label htmlFor="teacher">Assign ke Guru</Label>
                  <Select
                    value={formData.teacher_id || "none"}
                    onValueChange={(v) =>
                      setFormData({ ...formData, teacher_id: v === "none" ? "" : v })
                    }
                    disabled={isCreating}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Pilih guru (opsional)" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Tidak ada</SelectItem>
                      {teachers.map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.username}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setShowCreateModal(false)}
                disabled={isCreating}
              >
                Batal
              </Button>
              <Button onClick={handleCreateUser} disabled={isCreating}>
                {isCreating ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Menyimpan...
                  </>
                ) : (
                  <>
                    <Plus className="h-4 w-4 mr-1.5" />
                    Simpan
                  </>
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Edit Modal */}
        <Dialog open={showEditModal} onOpenChange={setShowEditModal}>
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Pencil className="h-5 w-5 text-blue-600" />
                Edit User
              </DialogTitle>
              <DialogDescription>
                Edit informasi user di bawah ini.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="edit-role">Role</Label>
                <Select
                  value={formData.role}
                  onValueChange={(v) =>
                    setFormData({
                      ...formData,
                      role: v as "student" | "teacher" | "superadmin",
                      teacher_id: v !== "student" ? "" : formData.teacher_id,
                    })
                  }
                  disabled={isUpdating}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Pilih role" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="student">👦 Siswa</SelectItem>
                    <SelectItem value="teacher">👨‍🏫 Pengajar</SelectItem>
                    <SelectItem value="superadmin">👑 Superadmin</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-email">Email</Label>
                <Input
                  id="edit-email"
                  value={formData.email}
                  onChange={(e) =>
                    setFormData({ ...formData, email: e.target.value })
                  }
                  disabled={isUpdating}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="edit-password">Password Baru (Kosongkan jika tidak diubah)</Label>
                <Input
                  id="edit-password"
                  type="password"
                  value={formData.password}
                  onChange={(e) =>
                    setFormData({ ...formData, password: e.target.value })
                  }
                  placeholder="Password baru"
                  disabled={isUpdating}
                />
              </div>
              {formData.role === "student" && (
                <div className="space-y-2">
                  <Label htmlFor="edit-teacher">Assign ke Guru</Label>
                  <Select
                    value={formData.teacher_id || "none"}
                    onValueChange={(v) =>
                      setFormData({ ...formData, teacher_id: v === "none" ? "" : v })
                    }
                    disabled={isUpdating}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Pilih guru" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">Tidak ada</SelectItem>
                      {teachers.map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.username}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="flex items-center gap-3 p-3 bg-muted rounded-lg">
                <input
                  type="checkbox"
                  id="is_active"
                  checked={formData.is_active}
                  onChange={(e) =>
                    setFormData({ ...formData, is_active: e.target.checked })
                  }
                  className="w-5 h-5 rounded"
                  disabled={isUpdating}
                />
                <Label htmlFor="is_active" className="cursor-pointer">
                  User aktif
                </Label>
              </div>
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => setShowEditModal(false)}
                disabled={isUpdating}
              >
                Batal
              </Button>
              <Button onClick={handleUpdateUser} disabled={isUpdating}>
                {isUpdating ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Menyimpan...
                  </>
                ) : (
                  <>
                    <CheckCircle className="h-4 w-4 mr-1.5" />
                    Simpan
                  </>
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Delete Modal */}
        <AlertDialog open={showDeleteModal} onOpenChange={setShowDeleteModal}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle className="flex items-center gap-2">
                <Trash2 className="h-5 w-5 text-red-600" />
                Hapus User?
              </AlertDialogTitle>
              <AlertDialogDescription>
                Apakah Anda yakin ingin menghapus{" "}
                <strong>{selectedUser?.username}</strong>?
                <br />
                <span className="text-red-500 text-xs">
                  ⚠️ Semua data progress akan ikut terhapus.
                </span>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={isDeleting}>Batal</AlertDialogCancel>
              <AlertDialogAction
                onClick={handleDeleteUser}
                disabled={isDeleting}
                className="bg-red-600 hover:bg-red-700"
              >
                {isDeleting ? (
                  <>
                    <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                    Menghapus...
                  </>
                ) : (
                  <>
                    <Trash2 className="h-4 w-4 mr-1.5" />
                    Hapus
                  </>
                )}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </TooltipProvider>
  );
}

// Users Table Component
function UsersTable({
  users,
  onEdit,
  onDelete,
}: {
  users: UserData[];
  onEdit: (user: UserData) => void;
  onDelete: (user: UserData) => void;
}) {
  if (users.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 gap-3">
        <Users className="h-12 w-12 text-muted-foreground/50" />
        <p className="text-muted-foreground">Tidak ada user ditemukan</p>
      </div>
    );
  }

  return (
    <div className="rounded-md border overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="sticky left-0 bg-white z-10 min-w-[80px]">User</TableHead>
            <TableHead className="min-w-[80px]">Role</TableHead>
            <TableHead className="min-w-[100px]">Guru</TableHead>
            <TableHead className="text-center min-w-[80px]">Status</TableHead>
            <TableHead className="text-center w-[80px]">Aksi</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {users.map((u) => (
            <TableRow key={u.id}>
              <TableCell className="sticky left-0 bg-white z-10">
                <div className="flex items-center gap-2 sm:gap-3">
                  <div
                    className={`w-8 h-8 sm:w-10 sm:h-10 rounded-full flex items-center justify-center text-white font-bold text-xs sm:text-sm flex-shrink-0 ${
                      u.role === "superadmin"
                        ? "bg-slate-700"
                        : u.role === "teacher"
                        ? "bg-amber-500"
                        : "bg-emerald-500"
                    }`}
                  >
                    {u.username?.charAt(0).toUpperCase() || "?"}
                  </div>
                  <div className="min-w-0">
                    <p className="font-medium text-sm sm:text-base truncate">{u.username}</p>
                    <p className="text-xs text-muted-foreground truncate hidden sm:block">
                      {u.email || `@${u.username}`}
                    </p>
                  </div>
                </div>
              </TableCell>
              <TableCell>
                <Badge
                  variant={
                    u.role === "superadmin"
                      ? "default"
                      : u.role === "teacher"
                      ? "secondary"
                      : "outline"
                  }
                  className={`text-xs ${
                    u.role === "superadmin"
                      ? "bg-slate-800"
                      : u.role === "teacher"
                      ? "bg-amber-100 text-amber-700 hover:bg-amber-100"
                      : "bg-emerald-100 text-emerald-700 hover:bg-emerald-100"
                  }`}
                >
                  {u.role === "superadmin"
                    ? "Admin"
                    : u.role === "teacher"
                    ? "Pengajar"
                    : "Siswa"}
                </Badge>
              </TableCell>
              <TableCell className="text-muted-foreground text-sm">
                {u.teacher_name || "-"}
              </TableCell>
              <TableCell className="text-center">
                <Badge
                  variant={u.is_active ? "default" : "destructive"}
                  className={`text-xs ${
                    u.is_active
                      ? "bg-green-100 text-green-700 hover:bg-green-100"
                      : ""
                  }`}
                >
                  {u.is_active ? "Aktif" : "Nonaktif"}
                </Badge>
              </TableCell>
              <TableCell className="text-center">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="icon" className="h-8 w-8">
                      <MoreHorizontal className="h-4 w-4" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onClick={() => onEdit(u)}>
                      <Pencil className="h-4 w-4 mr-2" />
                      Edit
                    </DropdownMenuItem>
                    {u.role !== "superadmin" && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onClick={() => onDelete(u)}
                          className="text-red-600"
                        >
                          <Trash2 className="h-4 w-4 mr-2" />
                          Hapus
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}

// Progress Table Component
function ProgressTable({ progress }: { progress: ProgressData[] }) {
  if (progress.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-16 gap-3">
        <Eye className="h-12 w-12 text-muted-foreground/50" />
        <p className="text-muted-foreground">Tidak ada data progress</p>
      </div>
    );
  }

  return (
    <div className="rounded-md border overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="sticky left-0 bg-white z-10 min-w-[140px]">Nama</TableHead>
            <TableHead className="text-center min-w-[70px]">XP</TableHead>
            <TableHead className="text-center min-w-[70px]">Hearts</TableHead>
            <TableHead className="text-center min-w-[70px]">Streak</TableHead>
            <TableHead className="text-center min-w-[80px]">Hijaiyah</TableHead>
            <TableHead className="text-center min-w-[70px]">Stories</TableHead>
            <TableHead className="text-center min-w-[70px]">Hadith</TableHead>
            <TableHead className="text-center min-w-[60px]">Iqro</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {progress.map((p) => (
            <TableRow key={p.id}>
              <TableCell className="font-medium sticky left-0 bg-white z-10 text-sm">{p.student_name}</TableCell>
              <TableCell className="text-center">
                <Badge
                  variant="secondary"
                  className="bg-amber-100 text-amber-700 text-xs"
                >
                  {p.xp} XP
                </Badge>
              </TableCell>
              <TableCell className="text-center text-sm">{p.hearts}/5 ❤️</TableCell>
              <TableCell className="text-center text-sm">{p.streak} 🔥</TableCell>
              <TableCell className="text-center text-sm">
                {p.hijaiyah_completed}/28
              </TableCell>
              <TableCell className="text-center text-sm">
                {p.stories_completed}/7
              </TableCell>
              <TableCell className="text-center text-sm">
                {p.hadith_completed}/20
              </TableCell>
              <TableCell className="text-center text-sm">
                {p.iqro_completed}/6
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  );
}
