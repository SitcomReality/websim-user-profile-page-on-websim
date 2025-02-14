const { createApp } = Vue;

async function initializeApp() {
  const [params, createdBy, colorScheme] = await Promise.all([
    window.__get_params__(),
    websim.getCreatedBy(),
    websim.getColorScheme()
  ]);

  const createdByUsername = createdBy?.username ?? params.pathname.split("/@").pop();

  const app = createApp({
    data() {
      return {
        user: null,
        currentUser: null,
        stats: null,
        newComment: "",
        comments: [],
        room: null,
        projects: [],
        likes: [],
        activeTab: "projects",
        followers: [],
        followersMeta: null,
        following: [],
        followingMeta: null,
        showFollowModal: false,
        modalType: null,
        customizeModalVisible: false,
        isDarkMode: false, 
        currentPage: 1,
        commentsPerPage: 5
      };
    },
    computed: {
      totalPages() {
        return Math.ceil(this.comments.length / this.commentsPerPage);
      },
      paginatedComments() {
        const startIndex = (this.currentPage - 1) * this.commentsPerPage;
        return this.comments.slice(startIndex, startIndex + this.commentsPerPage);
      },
      pageNumbers() {
        const pages = [];
        for (let i = 1; i <= this.totalPages; i++) {
          pages.push(i);
        }
        return pages;
      }
    },
    methods: {
      async fetchUser() {
        if (createdByUsername) {
          const response = await fetch("/api/v1/users/" + createdByUsername);
          const data = await response.json();
          this.user = data.user;
        }
      },
      async fetchProjects() {
        if (!createdByUsername) return;
        const params = new URLSearchParams({
          first: 100,
          count: true,
          has_site: true,
          posted: true,

        });
        const response = await fetch("/api/v1/users/" + createdByUsername + "/projects?" + params);
        const data = await response.json();
        this.projects = data.projects.data;

      },
      async fetchLikes() {
        if (!createdByUsername) return;
        const params = new URLSearchParams({
          first: 100
        });
        const response = await fetch("/api/v1/users/" + createdByUsername + "/likes?" + params);
        const data = await response.json();
        this.likes = data.likes.data;
      },
      async fetchFollowers() {
        if (!createdByUsername) return;
        const params = new URLSearchParams({
          first: 100,
          count: true
        });
        const response = await fetch("/api/v1/users/" + createdByUsername + "/followers?" + params);
        const data = await response.json();
        this.followers = data.followers.data;
        this.followersMeta = data.followers.meta;
      },
      async fetchUserStats() {
        if (!createdByUsername) return;
        const response = await fetch("/api/v1/users/" + createdByUsername + "/stats");
        const data = await response.json();
        this.stats = data.stats;
      },
      async fetchFollowing() {
        if (!createdByUsername) return;
        const params = new URLSearchParams({
          first: 100,
          count: true
        });
        const response = await fetch("/api/v1/users/" + createdByUsername + "/following?" + params);
        const data = await response.json();
        this.following = data.following.data;
        this.followingMeta = data.following.meta;
      },
      formatDate(dateString) {
        const date = new Date(dateString);
        return new Intl.DateTimeFormat("default", {
          day: "numeric",
          month: "long",
          year: "numeric"
        }).format(date);
      },
      async setupWebsimSocket() {
        return;
        if (!this.user) return;
        this.room = new WebsimSocket();
        this.room.onRecordChanged = id => {
          if (id === "messages_" + this.user.id) {
            this.updateComments();
          }
        };
        await this.updateComments();
      },
      async updateComments() {
        if (!this.room) return;
        const allMessages = (await this.room.store.get("messages_" + this.user.id)) || [];
        this.comments = allMessages;
      },
      async submitComment() {
        if (!this.currentUser?.id || !this.user) {
          alert("Please log in to comment");
          return;
        }
        if (!this.newComment.trim() || this.newComment.length > 220 || this.newComment.length < 2) return;
        const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000).toISOString();
        const recentMessages = this.comments.filter(comment => comment.user_id === this.currentUser.id && comment.timestamp > fiveMinutesAgo);
        if (recentMessages.length >= 2) {
          alert("Too many messages. Please wait before sending another.");
          return;
        }
        const message = this.newComment.trim();
        const timestamp = new Date().toISOString();
        const commentId = Date.now().toString();
        const currentUser = this.currentUser;
        await this.room.store.update({
          id: "messages_" + this.user.id,
          dependencies: {
            commentId,
            message,
            timestamp,
            currentUser
          },
          updateFunction: (messages = []) => {
            return [{
              id: commentId,
              username: currentUser.username,
              avatar_url: currentUser.avatar_url,
              message,
              timestamp,
              likes: [],
              user_id: currentUser.id
            }, ...messages];
          }
        });
        this.newComment = "";
        this.updateComments();
      },
      formatMessageTime(timestamp) {
        const date = new Date(timestamp);
        const now = new Date();
        const diff = now - date;
        if (diff < 60000) {
          return "just now";
        }
        if (diff < 3600000) {
          const minutes = Math.floor(diff / 60000);
          return minutes + "m ago";
        }
        if (diff < 86400000) {
          const hours = Math.floor(diff / 3600000);
          return hours + "h ago";
        }
        if (diff < 604800000) {
          const days = Math.floor(diff / 86400000);
          return days + "d ago";
        }
        return new Intl.DateTimeFormat("default", {
          month: "short",
          day: "numeric",
          year: date.getFullYear() !== now.getFullYear() ? "numeric" : undefined
        }).format(date);
      },
      async toggleLike(comment) {
        if (!this.currentUser?.id) return;
        const userId = this.currentUser.id;
        const commentId = comment.id;
        await this.room.store.update({
          id: "messages_" + this.user.id,
          dependencies: {
            userId,
            commentId
          },
          updateFunction: (messages = []) => {
            return messages.map(c => {
              if (c.id === commentId) {
                const userLiked = c.likes.includes(userId);
                return {
                  ...c,
                  likes: userLiked ? c.likes.filter(id => id !== userId) : [...c.likes, userId]
                };
              }
              return c;
            });
          }
        });
        this.updateComments();
      },
      async deleteComment(comment) {
        const commentId = comment.id;
        await this.room.store.update({
          id: "messages_" + this.user.id,
          dependencies: {
            commentId
          },
          updateFunction: (messages = []) => {
            return messages.filter(c => c.id !== commentId);
          }
        });
        this.updateComments();
      },
      showModal(type) {
        this.modalType = type;
        this.showFollowModal = true;
      },
      closeModal() {
        this.showFollowModal = false;
        this.modalType = null;
      },
      showCustomizeModal() {
        this.customizeModalVisible = true;
      },
      closeCustomizeModal() {
        this.customizeModalVisible = false;
      },
      createNewProject() {
        window.location.href = "https://websim.ai/new";
      },
      startPrompt() {
        window.location.href = "https://websim.ai/new?prompt=" + encodeURIComponent("make a profile for me that shows my projects and likes. make it ");
      },
      setActiveTab(tab) {
        this.activeTab = tab;
      },
      changePage(page) {
        this.currentPage = page;
      }
    },
    async created() {
      if (colorScheme === "dark") {
        this.isDarkMode = true;
        document.documentElement.classList.add("dark");
      }

      // First fetch user and currentUser
      await Promise.all([
        this.fetchUser(),
        websim.getUser().then(user => {
          this.currentUser = user;
        }),
        this.fetchUserStats() 
      ]);

      // Then fetch the rest of the data
      await Promise.all([
        this.fetchProjects(),
        this.fetchFollowers(),
        this.fetchFollowing(),
        this.fetchLikes(),
        this.setupWebsimSocket()
      ]);
    }
  });

  app.mount("#app");
  document.body.style.opacity = 1;
}

initializeApp();