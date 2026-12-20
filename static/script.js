        // ==========================================
        // 1. 自動設定エリア
        // ==========================================
        const GEMINI_API_KEY = "AQ.Ab8RN6JN8boBNwJbUToL4oqhORqFrGSNhkhGbum-js6w_COC3g";
        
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
            ? __firebase_config
            : defaultFirebaseConfig;
        const appId = typeof __app_id !== 'undefined' ? __app_id : 'shomonai-app';

        // DOM要素
        const generateBtn = document.getElementById("generateBoringThings");
        const latestText = document.getElementById("displayBoringThings");
        const statusMsg = document.getElementById("status-msg");
        const archiveList = document.getElementById("archive-list");
        const shareBtn = document.getElementById("shareOnX");

        let firebaseAuthApi = null;
        let firebaseFirestoreApi = null;
        let auth = null;
        let archivesRef = null;
        let currentUser = null;
        let latestGeneratedText = "";

        function showStatus(message) {
            const entry = document.createElement("p");
            entry.className = "status-entry";
            entry.textContent = message;
            statusMsg.appendChild(entry);
        }

        // Firebaseを遅延読込し、失敗しても生成ボタンの動作を維持する
        async function initFirebase() {
            showStatus("Firebase SDKを読み込んでいます...🥰");
            try {
                const [appModule, authModule, firestoreModule] = await Promise.all([
                    import("https://www.gstatic.com/firebasejs/11.6.1/firebase-app.js"),
                    import("https://www.gstatic.com/firebasejs/11.6.1/firebase-auth.js"),
                    import("https://www.gstatic.com/firebasejs/11.6.1/firebase-firestore.js")
                ]);
                const config = typeof firebaseConfig === "string"
                    ? JSON.parse(firebaseConfig)
                    : firebaseConfig;
                const app = appModule.initializeApp(config);
                auth = authModule.getAuth(app);
                const db = firestoreModule.getFirestore(app);
                archivesRef = firestoreModule.collection(db, "artifacts", appId, "public", "data", "shomonai_archives");
                firebaseAuthApi = authModule;
                firebaseFirestoreApi = firestoreModule;
                showStatus("Firebaseの初期化が完了しました。😢");
                await initAuth();
            } catch (error) {
                console.error("Firebase初期化エラー:", error);
                showStatus(`Firebase SDKの読込または初期化に失敗しました🤣: ${error.message}`);
            }
        }

        // 起動時に匿名認証を実行してデータベースへのアクセス権を取得
        async function initAuth() {
            try {
                if (typeof __initial_auth_token !== 'undefined' && __initial_auth_token) {
                    try {
                        const cred = await firebaseAuthApi.signInWithCustomToken(auth, __initial_auth_token);
                        currentUser = cred.user;
                    } catch (tokenErr) {
                        console.warn("カスタムトークン認証に失敗したため、匿名認証へ切り替えます:", tokenErr);
                        const cred = await firebaseAuthApi.signInAnonymously(auth);
                        currentUser = cred.user;
                    }
                } else {
                    const cred = await firebaseAuthApi.signInAnonymously(auth);
                    currentUser = cred.user;
                }
                startListeningArchives();
            } catch (err) {
                console.error("🤬認証エラー:", err);
                showStatus(`🤬Firebase認証に失敗しました。生成は続けられますが、保存できない場合があります: ${err.message}`);
            }
        }

        // ==========================================
        // 3. Gemini API で「しょうもない事」を生成する関数
        // ==========================================

        // APIが利用できない時などに使うフォールバック（内蔵リスト）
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
            // Clour
            const url = "https://generate-shomonai-things.ikkyo-3014.workers.dev/";
            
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

            let delay = 1000;
            let lastErrorDetail = "";
            for (let i = 0; i < 3; i++) {
                try {
                    // Cloudflare Workersへシンプルに prompt だけを送る（APIキーは不要！）
                    const response = await fetch(url, {
                        method: "POST",
                        headers: {
                            "Content-Type": "application/json"
                        },
                        body: JSON.stringify({ prompt: prompt })
                    });

                    if (response.ok) {
                        const data = await response.json();
                        console.log("Workerからの返却データ:", data);
                        
                        const modelOutput = data.steps?.find(o => o.type === "model_output") || data.steps?.[0];
                        const text = modelOutput?.content?.[0]?.text
                            || data.output?.text 
                            || data.steps?.[0]?.text 
                            || data.response?.text
                            || data.candidates?.[0]?.content?.parts?.[0]?.text
                            || data.text;
                        if (text) {
                            return text.trim();
                        }
                        lastErrorDetail = "レスポンスにテキストが含まれていませんでした: " + JSON.stringify(data);
                        break;
                    } else {
                        const errText = await response.text();
                        lastErrorDetail = `HTTP ${response.status}: ${errText}`;
                        console.warn(`API呼び出し失敗 (試行 ${i + 1}/3):`, lastErrorDetail);
                        if (response.status === 401 || response.status === 403) {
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

            console.info("APIが利用できないため、内蔵リストから生成します。", lastErrorDetail);
            const randomIndex = Math.floor(Math.random() * FALLBACK_SHOMONAI_LIST.length);
            return FALLBACK_SHOMONAI_LIST[randomIndex];
        }


        // ==========================================
        // 4. ボタンクリック時の処理（生成 ＆ Firestoreへ保存）
        // ==========================================
        generateBtn.addEventListener("click", async () => {
            generateBtn.disabled = true;
            shareBtn.disabled = true;
            latestGeneratedText = "";
            statusMsg.replaceChildren();
            showStatus("🤬生成処理を開始します。");
            latestText.classList.add("opacity-50");

            try {
                await new Promise(resolve => requestAnimationFrame(resolve));
                // Geminiで生成し、専用の表示要素へ安全に追加
                const generatedText = await generateShomonaiKoto(showStatus);
                const resultElement = document.createElement("p");
                resultElement.textContent = generatedText;
                latestText.replaceChildren(resultElement);
                latestGeneratedText = generatedText;
                shareBtn.disabled = false;
                showStatus("🥰結果を表示しました");

                if (currentUser && archivesRef) {
                    showStatus("Firebaseアーカイブへ保存中...");
                    try {
                        await firebaseFirestoreApi.addDoc(archivesRef, {
                            content: generatedText,
                            createdAt: firebaseFirestoreApi.serverTimestamp(),
                            clientTimestamp: Date.now()
                        });
                        showStatus("😢アーカイブへの保存が完了しました。");
                    } catch (saveError) {
                        console.error("アーカイブ保存エラー:", saveError);
                        showStatus(`😢生成結果は表示済みですが、保存に失敗しました: ${saveError.message}`);
                    }
                } else {
                    showStatus("🤣Firebase未接続のため、生成結果は保存されません。");
                }
            } catch (error) {
                console.error(error);
                showStatus(`🤣生成に失敗しました: ${error.message}`);
            } finally {
                generateBtn.disabled = false;
                latestText.classList.remove("opacity-50");
            }
        });

        shareBtn.addEventListener("click", () => {
            if (!latestGeneratedText) return;

            const intentUrl = new URL("https://twitter.com/intent/tweet");
            intentUrl.searchParams.set("text", latestGeneratedText);

            if (window.location.protocol === "http:" || window.location.protocol === "https:") {
                const pageUrl = new URL(window.location.href);
                pageUrl.search = "";
                pageUrl.hash = "";
                intentUrl.searchParams.set("url", pageUrl.href);
            }

            window.open(intentUrl.toString(), "_blank", "noopener,noreferrer");
            showStatus("Xの投稿画面を開きました。内容を確認して投稿してください。");
        });

        // ==========================================
        // 5. アーカイブのリアルタイム取得・表示（懐かしむ機能）
        // ==========================================
        function startListeningArchives() {
            if (!currentUser || !firebaseFirestoreApi || !archivesRef) return;

            firebaseFirestoreApi.onSnapshot(archivesRef, (snapshot) => {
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
                        dateStr = `${timestamp.getFullYear()}年${timestamp.getMonth() + 1}月${timestamp.getDate()}日 ${String(timestamp.getHours()).padStart(2, '0')}:${String(timestamp.getMinutes()).padStart(2, '0')} 作成`;
                    }

                    const card = document.createElement("div");
                    card.className = "aBoringCard";
                    card.innerHTML = `
                        <div class="time">
                            <span class="date">DATE:  ${dateStr}</span>
                        </div>
                        <p class="aBoringThing">${escapeHTML(data.content)}</p>
                    `;
                    archiveList.appendChild(card);
                });
            }, (error) => {
                console.error("データ取得エラー:", error);
                showStatus(`アーカイブの読み込みに失敗しました: ${error.message}`);
            });
        }

        // アプリ起動
        initFirebase();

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
