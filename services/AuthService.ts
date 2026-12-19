import { playReadingVoice } from './ReadingVoice';
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import { File as ExpoFile } from "expo-file-system";
import { Platform, TurboModuleRegistry } from "react-native";

export const API_URL =
  process.env.EXPO_PUBLIC_API_URL ||
  Constants.expoConfig?.extra?.apiUrl ||
  "http://localhost:1999";

export interface User {
  id: number;
  name: string;
  email: string;
  profilePicture?: string | null;
}

export interface AuthResponse {
  success: boolean;
  message: string;
  requiresPassword?: boolean;
  data?: {
    user: User;
    token: string;
  };
  error?: any;
}

export interface ReadingPlan {
  id: number;
  name: string;
  type?: string;
  currentDay: number;
  totalDays: number;
  chaptersPerDay: number;
  completedChapters: number;
  totalChapters: number;
  completedDays: number;
  startDate: string;
  endDate: string;
  progress: number;
}

export interface TodayReading {
  id: number;
  day: number;
  bookName: string;
  startChapter: number;
  endChapter: number;
  isCompleted: boolean;
}

class AuthService {
  private token: string | null = null;
  private user: User | null = null;
  private sessionListeners = new Set<() => void>();

  subscribeToSession = (listener: () => void) => {
    this.sessionListeners.add(listener);
    return () => { this.sessionListeners.delete(listener); };
  };

  private setSession(token: string | null, user: User | null) {
    const changed = token !== this.token;
    this.token = token;
    this.user = user;
    if (changed) this.sessionListeners.forEach(listener => listener());
  }

  /**
   * Inicializar serviço carregando dados do storage
   */
  async init() {
    try {
      const initialToken = this.token;
      if (initialToken) return;
      const token = await AsyncStorage.getItem("@auth_token");
      const userJson = await AsyncStorage.getItem("@auth_user");

      if (token && userJson && this.token === initialToken) {
        this.setSession(token, JSON.parse(userJson));
      }
    } catch (error) {
      console.error("Erro ao inicializar auth:", error);
    }
  }

  /**
   * Registrar novo usuário
   */
  async register(
    name: string,
    email: string,
    password: string,
    inviteCode?: string,
  ): Promise<AuthResponse> {
    try {
      const response = await fetch(`${API_URL}/auth/register`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name, email, password, ...(inviteCode?.trim() ? { inviteCode: inviteCode.trim().toUpperCase() } : {}) }),
      });

      const data: AuthResponse = await response.json();

      if (data.success && data.data) {
        this.setSession(data.data.token, data.data.user);

        await AsyncStorage.setItem("@auth_token", data.data.token);
        await AsyncStorage.setItem(
          "@auth_user",
          JSON.stringify(data.data.user),
        );
      }

      return data;
    } catch (error) {
      console.error("❌ Erro ao registrar:", error);
      const errorMessage =
        error instanceof Error ? error.message : "Erro desconhecido";
      const errorDetails = `URL: ${API_URL}\nErro: ${errorMessage}\nTipo: ${error instanceof TypeError ? "Network/Connection" : "Other"}`;

      const troubleshootMsg =
        error instanceof TypeError &&
        errorMessage.includes("Network request failed")
          ? "\n\n💡 Dicas:\n- Verifique sua conexão com internet\n- Tente conectar-se via WiFi\n- Redes móveis podem bloquear portas personalizadas"
          : "";

      return {
        success: false,
        message: `Erro ao conectar com o servidor\n\n${errorDetails}${troubleshootMsg}`,
        error,
      };
    }
  }

  async loginWithGoogle(idToken: string, inviteCode?: string, password?: string) {
    return this.authenticate('google', { idToken, inviteCode: inviteCode?.trim() || undefined, password });
  }

  /**
   * Fazer login
   */
  async login(email: string, password: string): Promise<AuthResponse> {
    return this.authenticate('login', { email, password });
  }

  private async authenticate(method: 'google' | 'login', body: object): Promise<AuthResponse> {
    try {
      const response = await fetch(`${API_URL}/auth/${method}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
      });

      const data: AuthResponse = await response.json();

      if (data.success && data.data) {
        this.setSession(data.data.token, data.data.user);

        await AsyncStorage.setItem("@auth_token", data.data.token);
        await AsyncStorage.setItem(
          "@auth_user",
          JSON.stringify(data.data.user),
        );
      }

      return data;
    } catch (error) {
      console.error("❌ Erro ao fazer login:", error);
      const errorMessage =
        error instanceof Error ? error.message : "Erro desconhecido";
      const errorDetails = `URL: ${API_URL}\nErro: ${errorMessage}\nTipo: ${error instanceof TypeError ? "Network/Connection" : "Other"}`;

      const troubleshootMsg =
        error instanceof TypeError &&
        errorMessage.includes("Network request failed")
          ? "\n\n💡 Dicas:\n- Verifique sua conexão com internet\n- Tente conectar-se via WiFi\n- Redes móveis podem bloquear portas personalizadas"
          : "";

      return {
        success: false,
        message: `Erro ao conectar com o servidor\n\n${errorDetails}${troubleshootMsg}`,
        error,
      };
    }
  }

  /**
   * Fazer logout
   */
  async logout(): Promise<void> {
    try {
      if (this.token) {
        await fetch(`${API_URL}/auth/logout`, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${this.token}`,
          },
        });
      }
    } catch (error) {
      console.error("Erro ao fazer logout:", error);
    } finally {
      try {
        await AsyncStorage.multiRemove(["@auth_token", "@auth_user"]);
      } finally {
        this.setSession(null, null);
      }
      await this.signOutFromGoogle();
    }
  }

  // Sem isso o Google reaproveita a última conta e pula o seletor no próximo login.
  private async signOutFromGoogle(): Promise<void> {
    if (Platform.OS !== "android" && Platform.OS !== "ios") return;
    if (!TurboModuleRegistry.get("RNGoogleSignin")) return;
    try {
      const { GoogleSignin } = await import("@react-native-google-signin/google-signin");
      await GoogleSignin.signOut();
    } catch (error) {
      console.error("Erro ao encerrar sessão do Google:", error);
    }
  }

  /**
   * Atualizar nome do usuário
   */
  async updateUserName(name: string): Promise<void> {
    const normalizedName = name.trim();
    const user = this.user;
    const token = this.token;
    if (!user) throw new Error("Usuário não autenticado");
    if (normalizedName.length < 3 || normalizedName.length > 100 || normalizedName.includes("@")) {
      throw new Error("Informe um nome de 3 a 100 caracteres, sem endereço de email.");
    }
    let savedName = normalizedName;
    if (token) {
      const response = await fetch(`${API_URL}/auth/profile`, {
        method: "PUT",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ name: normalizedName }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) {
        throw new Error(result.message || "Não foi possível salvar seu nome no servidor. Tente novamente.");
      }
      savedName = result.data?.name || normalizedName;
    }
    if (this.user?.id !== user.id || this.token !== token) {
      throw new Error("A sessão mudou. Entre novamente para atualizar seu nome.");
    }
    this.user = { ...user, name: savedName };
    await AsyncStorage.setItem("@auth_user", JSON.stringify(this.user));
  }

  /**
   * Upload de foto de perfil
   */
  async uploadProfilePicture(imageUri: string): Promise<{ success: boolean; synced?: boolean; profilePicture?: string; message?: string }> {
    try {
      if (!this.token) {
        throw new Error("Usuário não autenticado");
      }

      const endpoints: Array<{
        url: string;
        method: "POST" | "PUT";
        fieldName: string;
      }> = [
        {
          url: `${API_URL}/auth/profile/picture`,
          method: "POST",
          fieldName: "image",
        },
        {
          url: `${API_URL}/auth/profile-picture`,
          method: "POST",
          fieldName: "image",
        },
        {
          url: `${API_URL}/auth/profile`,
          method: "PUT",
          fieldName: "profilePicture",
        },
      ];

      let routeMissing = false;
      let hadNetworkError = false;
      let hadServerError = false;
      let lastMessage = "";

      for (const endpoint of endpoints) {
        let response: Response;
        try {
          // O fetch do Expo não aceita o formato { uri, type, name } do React Native
          // ("Unsupported FormDataPart implementation"); o File do expo-file-system é aceito.
          const formData = new FormData();
          formData.append(endpoint.fieldName, new ExpoFile(imageUri));
          response = await fetch(endpoint.url, {
            method: endpoint.method,
            headers: {
              Authorization: `Bearer ${this.token}`,
            },
            body: formData,
          });
        } catch (fetchError) {
          hadNetworkError = true;
          const networkMessage =
            fetchError instanceof Error
              ? fetchError.message
              : "Falha de conexão ao enviar imagem";
          lastMessage = networkMessage;
          console.warn(
            `[AuthService] Falha de rede em ${endpoint.method} ${endpoint.url}:`,
            fetchError,
          );
          continue;
        }

        const rawText = await response.text();
        let data: any = {};
        try {
          data = rawText ? JSON.parse(rawText) : {};
        } catch {
          data = { message: rawText };
        }

        const message =
          data?.message || data?.error?.message || data?.errors?.[0]?.message;
        if (message) {
          lastMessage = message;
        }

        if (response.status === 404) {
          routeMissing = true;
          continue;
        }

        if (data?.success) {
          const profilePicture =
            data?.profilePicture || data?.data?.profilePicture || imageUri;

          if (this.user) {
            this.user.profilePicture = profilePicture;
            await AsyncStorage.setItem("@auth_user", JSON.stringify(this.user));
          }

          return {
            success: true,
            synced: true,
            profilePicture,
            message: data?.message || "Foto de perfil atualizada com sucesso",
          };
        }

        hadServerError = true;
        continue;
      }

      if (this.user) {
        this.user.profilePicture = imageUri;
        await AsyncStorage.setItem("@auth_user", JSON.stringify(this.user));
      }

      // A foto só existe neste aparelho: outros usuários (ex.: na Comunidade) não a veem.
      return {
        success: true,
        synced: false,
        profilePicture: imageUri,
        message: hadNetworkError
          ? `Sem conexão com o servidor para upload (${lastMessage || "falha de rede"}). A foto foi salva localmente neste aparelho.`
          : routeMissing
            ? "O servidor atual não suporta upload de foto. A imagem foi salva localmente neste aparelho."
            : hadServerError
              ? `Não foi possível sincronizar a foto no servidor (${lastMessage || "erro no servidor"}). A imagem foi salva localmente neste aparelho.`
              : "A foto foi salva localmente neste aparelho.",
      };
    } catch (error) {
      console.error("Erro ao fazer upload da foto de perfil:", error);
      return {
        success: false,
        message: "Erro ao enviar a imagem",
      };
    }
  }

  /**
   * Remover foto de perfil
   */
  async removeProfilePicture(): Promise<{ success: boolean; message?: string }> {
    try {
      if (!this.token) {
        throw new Error("Usuário não autenticado");
      }

      const endpoints = [
        `${API_URL}/auth/profile/picture`,
        `${API_URL}/auth/profile-picture`,
      ];

      let routeMissing = false;
      let hadNetworkError = false;
      let hadServerError = false;
      let lastMessage = "";

      for (const endpoint of endpoints) {
        let response: Response;
        try {
          response = await fetch(endpoint, {
            method: "DELETE",
            headers: {
              Authorization: `Bearer ${this.token}`,
            },
          });
        } catch (fetchError) {
          hadNetworkError = true;
          const networkMessage =
            fetchError instanceof Error
              ? fetchError.message
              : "Falha de conexão ao remover imagem";
          lastMessage = networkMessage;
          console.warn(
            `[AuthService] Falha de rede em DELETE ${endpoint}:`,
            fetchError,
          );
          continue;
        }

        const rawText = await response.text();
        let data: any = {};
        try {
          data = rawText ? JSON.parse(rawText) : {};
        } catch {
          data = { message: rawText };
        }

        const message =
          data?.message || data?.error?.message || data?.errors?.[0]?.message;
        if (message) {
          lastMessage = message;
        }

        if (response.status === 404) {
          routeMissing = true;
          continue;
        }

        if (data?.success || response.ok) {
          if (this.user) {
            this.user.profilePicture = null;
            await AsyncStorage.setItem("@auth_user", JSON.stringify(this.user));
          }

          return {
            success: true,
            message: data?.message || "Foto de perfil removida com sucesso",
          };
        }

        hadServerError = true;
        continue;
      }

      if (this.user) {
        this.user.profilePicture = null;
        await AsyncStorage.setItem("@auth_user", JSON.stringify(this.user));
      }

      return {
        success: true,
        message: hadNetworkError
          ? "Sem conexão com o servidor para remover a foto. A imagem foi removida localmente neste aparelho."
          : routeMissing
            ? "O servidor atual não suporta remoção de foto. A imagem foi removida localmente neste aparelho."
            : hadServerError
              ? `Não foi possível sincronizar a remoção no servidor (${lastMessage || "erro no servidor"}). A imagem foi removida localmente neste aparelho.`
              : "A imagem foi removida localmente neste aparelho.",
      };
    } catch (error) {
      console.error("Erro ao remover foto de perfil:", error);
      return {
        success: false,
        message: "Erro ao remover a imagem",
      };
    }
  }

  /**
   * Verificar se está autenticado
   */
  isAuthenticated(): boolean {
    return !!this.token && !!this.user;
  }

  /**
   * Obter usuário atual
   */
  getUser(): User | null {
    return this.user;
  }

  /**
   * Obter token
   */
  getToken(): string | null {
    return this.token;
  }

  /**
   * Criar plano de leitura
   */
  async createReadingPlan(): Promise<any> {
    try {
      // Verificar token no AsyncStorage
      const storedToken = await AsyncStorage.getItem("@auth_token");

      if (storedToken !== this.token) {
        console.warn(
          "[AuthService] ⚠️ ATENÇÃO: Token em memória diferente do AsyncStorage!",
        );
        console.log(
          "[AuthService] Token em memória:",
          this.token?.substring(0, 30) + "...",
        );
        console.log(
          "[AuthService] Token no storage:",
          storedToken?.substring(0, 30) + "...",
        );
      }

      const response = await fetch(`${API_URL}/reading-plans`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.token}`,
          "Content-Type": "application/json",
        },
      });

      console.log("[AuthService] Status da resposta:", response.status);
      console.log("[AuthService] Status Text:", response.statusText);

      // Log dos headers da resposta
      console.log("[AuthService] 📄 Response Headers:");
      response.headers.forEach((value, key) => {
        console.log(`[AuthService]   ${key}: ${value}`);
      });

      if (!response.ok) {
        console.error(
          "[AuthService] ❌ Resposta não OK:",
          response.status,
          response.statusText,
        );
        const errorText = await response.text();
        console.error("[AuthService] Corpo do erro:", errorText);

        // Tentar parsear como JSON se possível
        try {
          const errorJson = JSON.parse(errorText);
          console.error(
            "[AuthService] Erro estruturado:",
            JSON.stringify(errorJson, null, 2),
          );
        } catch {
          console.error("[AuthService] Erro em texto puro:", errorText);
        }

        return {
          success: false,
          message: `Erro HTTP ${response.status}: ${errorText || response.statusText}`,
        };
      }

      const jsonData = await response.json();
      console.log(
        "[AuthService] Dados JSON recebidos:",
        JSON.stringify(jsonData, null, 2),
      );
      return jsonData;
    } catch (error) {
      console.error("[AuthService] Erro ao criar plano:", error);
      console.error(
        "[AuthService] Tipo do erro:",
        error instanceof Error ? error.constructor.name : typeof error,
      );
      console.error(
        "[AuthService] Mensagem:",
        error instanceof Error ? error.message : String(error),
      );
      console.error(
        "[AuthService] Stack:",
        error instanceof Error ? error.stack : "N/A",
      );
      return {
        success: false,
        message: `Erro ao conectar com o servidor: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  /**
   * Criar plano de leitura customizado (sequencial ou intercalado)
   */
  async createCustomReadingPlan(planData: {
    name: string;
    type: string;
    startDate: string;
    endDate: string;
    totalDays: number;
    readings?: any[]; // OPCIONAL - backend gera automaticamente se não fornecido
  }): Promise<{ success: boolean; message: string; data?: any }> {
    try {
      console.log("[AuthService] 📤 INÍCIO createCustomReadingPlan");
      console.log("[AuthService] Plano:", planData.name);
      console.log("[AuthService] Type:", planData.type);
      console.log(
        "[AuthService] Leituras enviadas?",
        planData.readings
          ? `Sim (${planData.readings.length})`
          : "Não (backend gerará automaticamente)",
      );
      console.log("[AuthService] Token presente?", !!this.token);
      console.log("[AuthService] URL:", `${API_URL}/reading-plans/custom`);

      const requestBody = JSON.stringify(planData);
      console.log(
        "[AuthService] Tamanho do body:",
        requestBody.length,
        "bytes",
      );

      const response = await fetch(`${API_URL}/reading-plans/custom`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.token}`,
          "Content-Type": "application/json",
        },
        body: requestBody,
      });

      console.log(
        "[AuthService] ✅ Resposta recebida - Status:",
        response.status,
      );

      if (!response.ok) {
        const errorText = await response.text();
        console.error(
          "[AuthService] ❌ Erro ao criar plano customizado:",
          errorText,
        );
        return {
          success: false,
          message: `Erro HTTP ${response.status}: ${errorText || response.statusText}`,
        };
      }

      const jsonData = await response.json();
      console.log(
        "[AuthService] ✅ Plano customizado criado no backend:",
        jsonData,
      );
      return jsonData;
    } catch (error) {
      console.error(
        "[AuthService] ❌ EXCEÇÃO ao criar plano customizado:",
        error,
      );
      console.error(
        "[AuthService] Tipo:",
        error instanceof Error ? error.constructor.name : typeof error,
      );
      console.error(
        "[AuthService] Mensagem:",
        error instanceof Error ? error.message : String(error),
      );
      return {
        success: false,
        message: `Erro ao conectar com o servidor: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  /**
   * Criar plano de leitura para iniciantes (baseado em versículos)
   */
  async createBeginnerReadingPlan(): Promise<{
    success: boolean;
    message: string;
    data?: any;
  }> {
    try {
      console.log("[AuthService] 📤 INÍCIO createBeginnerReadingPlan");
      console.log("[AuthService] Token presente?", !!this.token);
      console.log("[AuthService] URL:", `${API_URL}/reading-plans/beginner`);

      const response = await fetch(`${API_URL}/reading-plans/beginner`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.token}`,
          "Content-Type": "application/json",
        },
      });

      console.log(
        "[AuthService] ✅ Resposta recebida - Status:",
        response.status,
      );

      if (!response.ok) {
        const errorText = await response.text();
        console.error(
          "[AuthService] ❌ Erro ao criar plano para iniciantes:",
          errorText,
        );
        return {
          success: false,
          message: `Erro HTTP ${response.status}: ${errorText || response.statusText}`,
        };
      }

      const jsonData = await response.json();
      console.log(
        "[AuthService] ✅ Plano para iniciantes criado no backend:",
        jsonData,
      );
      return jsonData;
    } catch (error) {
      console.error(
        "[AuthService] ❌ EXCEÇÃO ao criar plano para iniciantes:",
        error,
      );
      console.error(
        "[AuthService] Tipo:",
        error instanceof Error ? error.constructor.name : typeof error,
      );
      console.error(
        "[AuthService] Mensagem:",
        error instanceof Error ? error.message : String(error),
      );
      return {
        success: false,
        message: `Erro ao conectar com o servidor: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  /**
   * Obter plano ativo
   */
  async getActivePlan(): Promise<{
    success: boolean;
    data: { plan: ReadingPlan; todayReadings: TodayReading[] } | null;
  }> {
    try {
      console.log("=== GET ACTIVE PLAN REQUEST ===");
      console.log("API URL:", `${API_URL}/reading-plans/active`);
      console.log("Token exists:", !!this.token);
      console.log(
        "Token preview:",
        this.token ? `${this.token.substring(0, 20)}...` : "null",
      );

      const response = await fetch(`${API_URL}/reading-plans/active`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${this.token}`,
        },
      });

      console.log("Response status:", response.status);
      console.log("Response ok:", response.ok);

      const data = await response.json();
      console.log("Response data:", JSON.stringify(data, null, 2));
      console.log("=== GET ACTIVE PLAN RESPONSE ===");

      return data;
    } catch (error) {
      console.error("=== ERROR IN GET ACTIVE PLAN ===");
      console.error("Erro ao buscar plano:", error);
      return {
        success: false,
        data: null,
      };
    }
  }

  /**
   * Obter todas as leituras do plano ativo
   */
  async getAllPlanReadings(): Promise<{
    success: boolean;
    data: TodayReading[] | null;
  }> {
    try {
      const response = await fetch(`${API_URL}/reading-plans/all-readings`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${this.token}`,
        },
      });

      return await response.json();
    } catch (error) {
      console.error("Erro ao buscar todas as leituras:", error);
      return {
        success: false,
        data: null,
      };
    }
  }

  /**
   * Completar leitura do dia
   */
  async completeDay(day: number): Promise<any> {
    try {
      const before = await this.getActivePlan();
      console.log("Chamando completeDay com day:", day);
      const response = await fetch(`${API_URL}/reading-plans/complete`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ day }),
      });

      const result = await response.json();
      if (result.success && result.message !== 'Este dia já estava concluído.') {
        const plan = before.success ? before.data?.plan : null;
        const dateParts = plan?.startDate?.split('T')[0].split('-').map(Number);
        const start = dateParts ? new Date(dateParts[0], dateParts[1] - 1, dateParts[2]) : null;
        const now = new Date();
        const due = start ? Math.min(plan?.totalDays ?? 0, Math.max(0, Math.round((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(start.getFullYear(), start.getMonth(), start.getDate())) / 86400000))) : 0;
        playReadingVoice(result.data?.isCompleted ? 'planCompleted' : due > 0 && day === due ? 'caughtUp' : 'reading');
      }
      return result;
    } catch (error) {
      console.error("Erro ao completar dia:", error);
      return {
        success: false,
        message: "Erro ao conectar com o servidor",
      };
    }
  }

  /**
   * Obter histórico
   */
  async getHistory(): Promise<any> {
    try {
      const response = await fetch(`${API_URL}/reading-plans/history`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${this.token}`,
        },
      });

      return await response.json();
    } catch (error) {
      console.error("Erro ao buscar histórico:", error);
      return {
        success: false,
        data: [],
      };
    }
  }

  /**
   * Obter histórico completo (últimas 100 leituras)
   */
  async getAllHistory(): Promise<any> {
    try {
      const response = await fetch(`${API_URL}/reading-plans/all-history`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${this.token}`,
        },
      });

      return await response.json();
    } catch (error) {
      console.error("Erro ao buscar histórico completo:", error);
      return {
        success: false,
        data: [],
      };
    }
  }

  /**
   * Desmarcar leitura de um dia
   */
  async unmarkDay(day: number): Promise<any> {
    try {
      const response = await fetch(`${API_URL}/reading-plans/unmark`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${this.token}`,
        },
        body: JSON.stringify({ day }),
      });

      return await response.json();
    } catch (error) {
      console.error("Erro ao desmarcar dia:", error);
      return {
        success: false,
        message: "Erro ao conectar com o servidor",
      };
    }
  }

  /**
   * Excluir plano de leitura
   */
  async deletePlan(): Promise<any> {
    try {
      const response = await fetch(`${API_URL}/reading-plans`, {
        method: "DELETE",
        headers: {
          Authorization: `Bearer ${this.token}`,
        },
      });

      return await response.json();
    } catch (error) {
      console.error("Erro ao excluir plano:", error);
      return {
        success: false,
        message: "Erro ao conectar com o servidor",
      };
    }
  }

  /**
   * Buscar estatísticas do usuário
   */
  async getStats(): Promise<any> {
    try {
      const response = await fetch(`${API_URL}/auth/stats`, {
        method: "GET",
        headers: {
          Authorization: `Bearer ${this.token}`,
          "Content-Type": "application/json",
        },
      });

      if (!response.ok) {
        throw new Error("Falha ao buscar estatísticas");
      }

      return await response.json();
    } catch (error) {
      console.error("Erro ao buscar estatísticas:", error);
      return {
        success: false,
        message: "Erro ao conectar com o servidor",
        data: null,
      };
    }
  }
}

export default new AuthService();
