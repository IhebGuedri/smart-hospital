package org.example.hospital_backend.entity;
import jakarta.persistence.*;
import lombok.Data;

import java.util.List;


@Entity
@Data
public class Admin extends Personnel{


    @OneToMany(mappedBy = "admin", cascade = CascadeType.ALL, orphanRemoval = true)
    private List<Doctor> doctors;
    
}