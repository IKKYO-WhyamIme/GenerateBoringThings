        import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js";
        import { getAuth, signInAnonymously, signInWithCustomToken } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js";
        import { getFirestore, collection, addDoc, onSnapshot, serverTimestamp } from "https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js";

        // ==========================================
        // 1. 自動設定エリア（プレビュー環境でそのまま動作します）
        // ※ご自身のGitHub Pagesに公開する際は、ここをご自身のキーに書き換えてください
        // ==========================================
        const GEMINI_API_KEY = "AIzaSyAr-NRuhFMTKCugM6m6yvewOzWXK3yLHyI"; // プレビュー環境では空文字のままで自動接続されます
        
        const defaultFirebaseConfig = {

            apiKey: "AIzaSyClwpUWPShe6kKwH748QkYKOimLHiZwwow",
            authDomain: "shomonaithings.firebaseapp.com",
            projectId: "shomonaithings",
            storageBucket: "shomonaithings.firebasestorage.app",
            messagingSenderId: "848721237054",
            appId: "1:848721237054:web:66be2aac1ab3429306ad6f"
        };


        // 環境変数があれば自動読み込み、なければ上記の設定を使用
        const firebaseConfig = typeof __firebase_config !== 'undefined' 
            ? JSON.parse(__firebase_config) 
            : defaultFirebaseConfig;
        const appId = typeof __app_id !== 'undefined' ? __app_id : 'shomonai-app';

        // ==========================================
        // 2. Firebase 初期化 ＆ 認証
        // ==========================================
        const app = initializeApp(firebaseConfig);
        const auth = getAuth(app);
        const db = getFirestore(app);
        
        // データを保存するコレクションのパス
        const archivesRef = collection(db, 'artifacts', appId, 'public', 'data', 'shomonai_archives');

        // DOM要素
        const generateBtn = document.getElementById("generateBoringThings");
        const latestText = document.getElementById("displayBoringThings");
        const statusMsg = document.getElementById("status-msg");
        const archiveList = document.getElementById("archive-list");

        let currentUser = null;

        // 起動時に匿名認証を実行してデータベースへのアクセス権を取得
        async function initAuth() {
            try {
                if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
                    try {
                        const cred = await signInWithCustomToken(auth, __initial_auth_token);
                        currentUser = cred.user;
                    } catch (tokenErr) {
                        console.warn("カスタムトークン認証に失敗したため、匿名認証へ切り替えます:", tokenErr);
                        const cred = await signInAnonymously(auth);
                        currentUser = cred.user;
                    }
                } else {
                    const cred = await signInAnonymously(auth);
                    currentUser = cred.user;
                }
                startListeningArchives();
            } catch (err) {
                console.error("認証エラー:", err);
                statusMsg.textContent = "データベースへの接続準備に失敗しました。";
            }
        }

        // ==========================================
        // 3. Gemini API で「しょうもない事」を生成する関数
        // ==========================================
        // プレビュー環境でAPIキー制限等により403エラーが出た場合のフォールバック用ネタ
        const FALLBACK_SHOMONAI_LIST = [
            "消しゴムの角が丸くなると、急に他人行儀になる気がする。",
            "冷蔵庫のドアを閉める直前、中の電気が消える瞬間を見届けようとして結局見られない。",
            "右足の靴下だけ、いつも少しだけ左足より早く寿命を迎える。",
            "エレベーターの「閉」ボタンを連打するけど、実際は1回押すのと0.1秒も変わらないらしい。",
            "スマホの充電器を挿すとき、なぜか3回に2回は裏表を間違える（Type-Cでも一瞬迷う）。",
            "シャンプーのボトルが残り少なくなると、お湯を入れて延命処置を施す謎の責任感が湧く。",
            "歩いているとき、タイルの継ぎ目を踏まないように歩いたところで誰にも褒められない。"
        ];

        async function generateShomonaiKoto() {
            const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${GEMINI_API_KEY}`;
            
            const prompt = `
あなたは「人生の役に全く立たない、最高にしょうもない事」を考える天才です。
以下の条件で、思わず「だから何だよ」「どうでもいいな」と脱力するような短い文章を1つだけ出力してください。

条件：
- 1文〜2文（80文字以内）で簡潔に。
- 誰かを傷つける内容や下品な内容はNG。
- 日常の些細な違和感、架空の豆知識、どうでもいい新発見などのジャンルからランダムに。
- 解説や前置きは一切不要。生成した「しょうもない事」のテキストのみを出力すること。

例：
・消しゴムの角が丸くなると、急に他人行儀になる気がする。
・冷蔵庫のドアを閉める直前、中の電気が消える瞬間を見届けようとして結局見られない。
・右足の靴下だけ、いつも少しだけ左足より早く寿命を迎える。
`;

            // リトライ処理付きFetch
            let delay = 1000;
            let lastErrorDetail = "";
            for (let i = 0; i < 3; i++) {
                try {
                    const response = await fetch(url, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            contents: [{ parts: [{ text: prompt }] }],
                            generationConfig: {
                                temperature: 1.2, // 創造性（ランダム性）を高める
                            }
                        })
                    });

                    if (response.ok) {
                        const data = await response.json();
                        const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
                        if (text) {
                            return text.trim();
                        }
                        lastErrorDetail = "レスポンスにテキストが含まれていませんでした。";
                    } else {
                        const errText = await response.text();
                        lastErrorDetail = `HTTP ${response.status}: ${errText}`;
                        console.warn(`API呼び出し失敗 (試行 ${i + 1}/3):`, lastErrorDetail);
                        // 403(権限エラー)の場合はリトライしても解決しないため早期に抜ける
                        if (response.status === 403) {
                            break;
                        }
                    }
                } catch (fetchErr) {
                    lastErrorDetail = fetchErr.message;
                    console.warn(`ネットワークエラー (試行 ${i + 1}/3):`, fetchErr);
                }
                await new Promise(res => setTimeout(res, delay));
                delay *= 2;
            }

            // APIが利用できない環境（403など）の場合はフォールバックを返す
            console.info("APIが利用できないため、内蔵リストから生成します。", lastErrorDetail);
            const randomIndex = Math.floor(Math.random() * FALLBACK_SHOMONAI_LIST.length);
            return FALLBACK_SHOMONAI_LIST[randomIndex];
        }

        // ==========================================
        // 4. ボタンクリック時の処理（生成 ＆ Firestoreへ保存）
        // ==========================================
        generateBtn.addEventListener("click", async () => {
            if (!currentUser) {
                statusMsg.textContent = "接続準備中です。少し待ってからもう一度押してください。";
                return;
            }

            generateBtn.disabled = true;
            statusMsg.textContent = "AIがしょうもない事をひねり出しています...";
            latestText.classList.add("opacity-50");

            try {
                // 1. Geminiで生成
                const generatedText = await generateShomonaiKoto();
                
                // 2. 画面に表示
                latestText.textContent = generatedText;
                statusMsg.textContent = "アーカイブに保存中...";

                // 3. Firestoreに保存（クライアント時刻も念のため保持）
                await addDoc(archivesRef, {
                    content: generatedText,
                    createdAt: serverTimestamp(),
                    clientTimestamp: Date.now()
                });

                statusMsg.textContent = "生成してアーカイブに刻みました！";
            } catch (error) {
                console.error(error);
                statusMsg.textContent = "エラーが発生しました。時間をおいて試してください。";
            } finally {
                generateBtn.disabled = false;
                latestText.classList.remove("opacity-50");
                setTimeout(() => { statusMsg.textContent = ""; }, 4000);
            }
        });

        // ==========================================
        // 5. アーカイブのリアルタイム取得・表示（懐かしむ機能）
        // ==========================================
        function startListeningArchives() {
            if (!currentUser) return;

            onSnapshot(archivesRef, (snapshot) => {
                archiveList.innerHTML = "";
                if (snapshot.empty) {
                    archiveList.innerHTML = `<p class="text-center text-stone-500 py-8">まだしょうもない事が生み出されていません。最初の1件を作ってみましょう！</p>`;
                    return;
                }

                // メモリ上で新しい順に並び替え
                const items = [];
                snapshot.forEach((doc) => {
                    items.push({ id: doc.id, ...doc.data() });
                });

                items.sort((a, b) => {
                    const timeA = a.createdAt ? a.createdAt.toMillis() : (a.clientTimestamp || 0);
                    const timeB = b.createdAt ? b.createdAt.toMillis() : (b.clientTimestamp || 0);
                    return timeB - timeA;
                });

                items.forEach((data) => {
                    // 日時のフォーマット（なつかしさを演出）
                    let dateStr = "たった今";
                    const timestamp = data.createdAt ? data.createdAt.toDate() : (data.clientTimestamp ? new Date(data.clientTimestamp) : null);
                    
                    if (timestamp) {
                        dateStr = `${timestamp.getFullYear()}年${timestamp.getMonth() + 1}月${timestamp.getDate()}日 ${String(timestamp.getHours()).padStart(2, '0')}:${String(timestamp.getMinutes()).padStart(2, '0')} に生まれた記憶`;
                    }

                    const card = document.createElement("div");
                    card.className = "paper-card rounded p-4 transition hover:bg-amber-50/50";
                    card.innerHTML = `
                        <p class="text-stone-800 text-base mb-2 leading-relaxed">${escapeHTML(data.content)}</p>
                        <div class="text-right">
                            <span class="text-xs text-stone-400">🕰️ ${dateStr}</span>
                        </div>
                    `;
                    archiveList.appendChild(card);
                });
            }, (error) => {
                console.error("データ取得エラー:", error);
                statusMsg.textContent = "記録の読み込みに失敗しました。";
            });
        }

        // アプリ起動
        initAuth();

        // XSS対策用のエスケープ関数
        function escapeHTML(str) {
            return str.replace(/[&<>'"]/g, 
                tag => ({
                    '&': '&amp;',
                    '<': '&lt;',
                    '>': '&gt;',
                    "'": '&#39;',
                    '"': '&quot;'
                }[tag] || tag)
            );
        }
