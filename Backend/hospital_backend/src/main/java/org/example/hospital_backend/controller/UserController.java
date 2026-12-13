package org.example.hospital_backend.controller;

import org.example.hospital_backend.dto.AdminRegisterRequest;
import org.example.hospital_backend.dto.StaffLoginRequest;
import org.example.hospital_backend.dto.TokenResponse;
import org.example.hospital_backend.dto.UserResponse;
import org.example.hospital_backend.entity.*;
import org.example.hospital_backend.service.UserService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Controller;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/auth")
public class UserController {

    @Autowired
    private UserService userService;

    @PostMapping("/register/admin")
    public UserResponse registerAdmin(@RequestBody AdminRegisterRequest req) {
        Admin a = new Admin();
        a.setName(req.name());
        a.setAge(req.age());
        a.setEmail(req.email());
        a.setPassword(req.password());
        a.setRole(Role.ADMIN);
        Personnel saved = userService.registerPersonnel(a);
        return new UserResponse(saved.getId(), saved.getName(), "ADMIN");
    }
    @PostMapping("/login/staff")
    public TokenResponse loginStaff(@RequestBody StaffLoginRequest req) {
        return userService.verify(req);
    }

}
